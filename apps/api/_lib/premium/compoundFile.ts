// HWP 와 DOC 를 가르는 복합 파일(MS-CFB) 읽기. 루트 바로 아래 스트림 하나의 앞부분만 읽는다.
// 사용자가 올린 파일이라 범위 밖 읽기와 순환하는 사슬은 모두 읽기 실패로 본다.

const SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const END_OF_CHAIN = 0xfffffffe;
const NO_ENTRY = 0xffffffff;
const HEADER_DIFAT_ENTRIES = 109;
const ENTRY_BYTES = 128;
const STREAM_ENTRY = 2;
const MINI_SECTOR_BYTES = 64;
const HEAD_BYTES = 64;

function broken(): never {
  throw new RangeError("broken compound file");
}

function openSectors(file: Buffer) {
  if (!file.subarray(0, 8).equals(SIGNATURE)) broken();
  const shift = file.readUInt16LE(30);
  if (shift !== 9 && shift !== 12) broken();
  const size = 1 << shift;
  const count = Math.floor(file.length / size) - 1;
  const at = (sector: number) =>
    sector < count ? (sector + 1) * size : broken();

  // FAT 섹터의 위치는 헤더의 109칸과 그 뒤 DIFAT 섹터 사슬에 있다.
  const fatCount = file.readUInt32LE(44);
  if (fatCount > count) broken();
  const fat: number[] = [];
  for (let i = 0; i < Math.min(fatCount, HEADER_DIFAT_ENTRIES); i++) {
    fat.push(file.readUInt32LE(76 + i * 4));
  }
  let difat = file.readUInt32LE(68);
  while (fat.length < fatCount) {
    const offset = at(difat);
    for (let i = 0; i < size / 4 - 1 && fat.length < fatCount; i++) {
      fat.push(file.readUInt32LE(offset + i * 4));
    }
    difat = file.readUInt32LE(offset + size - 4);
  }

  const next = (sector: number) => {
    const fatSector = fat[Math.floor(sector / (size / 4))] ?? broken();
    return file.readUInt32LE(at(fatSector) + (sector % (size / 4)) * 4);
  };
  const chain = (start: number) => {
    const sectors: number[] = [];
    for (let sector = start; sector !== END_OF_CHAIN; sector = next(sector)) {
      if (sector >= count || sectors.length >= count) broken();
      sectors.push(sector);
    }
    return sectors;
  };
  return { size, at, chain };
}

function readHead(file: Buffer, name: string): Buffer | null {
  const { size, at, chain } = openSectors(file);
  const directory = chain(file.readUInt32LE(48));
  const perSector = size / ENTRY_BYTES;
  const entry = (id: number) => {
    const sector = directory[Math.floor(id / perSector)] ?? broken();
    const offset = at(sector) + (id % perSector) * ENTRY_BYTES;
    return file.subarray(offset, offset + ENTRY_BYTES);
  };

  const root = entry(0);
  const pending = [root.readUInt32LE(76)];
  const seen = new Set<number>();
  while (pending.length > 0) {
    const id = pending.pop() as number;
    if (id === NO_ENTRY) continue;
    if (seen.has(id)) broken();
    seen.add(id);
    const found = entry(id);
    // 이름 길이는 끝의 NUL 2바이트를 포함한다.
    const nameBytes = Math.max(found.readUInt16LE(64) - 2, 0);
    if (
      found.readUInt8(66) === STREAM_ENTRY &&
      found.toString("utf16le", 0, Math.min(nameBytes, 62)) === name
    ) {
      const length = found.readUInt32LE(120);
      if (length === 0) return null;
      const start = found.readUInt32LE(116);
      let offset: number;
      // 작은 스트림은 루트가 가진 미니 스트림 안에 64바이트 단위로 있다.
      if (length < file.readUInt32LE(56)) {
        const mini = start * MINI_SECTOR_BYTES;
        const sector =
          chain(root.readUInt32LE(116))[Math.floor(mini / size)] ?? broken();
        offset = at(sector) + (mini % size);
      } else {
        offset = at(start);
      }
      return file.subarray(offset, offset + Math.min(length, HEAD_BYTES));
    }
    pending.push(found.readUInt32LE(68), found.readUInt32LE(72));
  }
  return null;
}

/** 루트 아래 그 이름의 스트림 앞 64바이트. 스트림이 없거나 비었거나 파일이 깨졌으면 null. */
export function compoundStreamHead(file: Buffer, name: string): Buffer | null {
  try {
    return readHead(file, name);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
