// DOCX(zip) 확인. 적힌 크기와 개수를 믿지 않고 실제로 세면서 풀고, 한도를 넘으면 멈춘다.

import { inflateRawSync } from "node:zlib";

const MAX_ENTRIES = 1000;
const MAX_INFLATED_BYTES = 100 * 1024 * 1024;
const END_SIGNATURE = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;
const REQUIRED = ["[Content_Types].xml", "word/document.xml"];

function slice(file: Buffer, start: number, length: number) {
  if (start + length > file.length) throw new RangeError("broken zip");
  return file.subarray(start, start + length);
}

/** 중앙 디렉터리를 읽어 이름을 모은다. 읽을 수 없거나 한도를 넘으면 null. */
function entryNames(file: Buffer): Set<string> | null {
  const end = file.lastIndexOf(END_SIGNATURE);
  if (end < 0) return null;
  let position = file.readUInt32LE(end + 16);
  const stop = position + file.readUInt32LE(end + 12);
  const names = new Set<string>();
  let inflated = 0;
  let packedTotal = 0;
  for (let count = 1; position < stop; count++) {
    if (count > MAX_ENTRIES) return null;
    if (file.readUInt32LE(position) !== CENTRAL_SIGNATURE) return null;
    const method = file.readUInt16LE(position + 10);
    const packed = file.readUInt32LE(position + 20);
    const nameBytes = file.readUInt16LE(position + 28);
    const local = file.readUInt32LE(position + 42);
    // 여러 항목이 같은 조각을 가리키면 풀린 크기가 0 이어도 같은 일을 되풀이한다.
    packedTotal += packed;
    if (packedTotal > file.length) return null;
    if (file.readUInt32LE(local) !== LOCAL_SIGNATURE) return null;
    const data = slice(
      file,
      local +
        30 +
        file.readUInt16LE(local + 26) +
        file.readUInt16LE(local + 28),
      packed,
    );
    if (method === DEFLATED) {
      // 남은 한도를 넘는 순간 zlib 이 RangeError 를 던진다. 0 은 받지 않아 1 로 둔다.
      inflated += inflateRawSync(data, {
        maxOutputLength: Math.max(MAX_INFLATED_BYTES - inflated, 1),
      }).length;
    } else if (method === STORED) {
      inflated += data.length;
    } else {
      return null;
    }
    if (inflated > MAX_INFLATED_BYTES) return null;
    names.add(slice(file, position + 46, nameBytes).toString("utf8"));
    position +=
      46 +
      nameBytes +
      file.readUInt16LE(position + 30) +
      file.readUInt16LE(position + 32);
  }
  return names;
}

export function isDocx(file: Buffer): boolean {
  try {
    const names = entryNames(file);
    return REQUIRED.every((name) => names?.has(name));
  } catch (error) {
    // 범위 밖 읽기와 한도 초과는 RangeError, 깨진 압축은 zlib 의 Z_ 코드다.
    const code = (error as NodeJS.ErrnoException).code;
    if (error instanceof RangeError || code?.startsWith("Z_")) return false;
    throw error;
  }
}
