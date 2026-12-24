// 올린 파일의 내용 확인. 확장자나 Content-Type 이 아니라 파일 바이트를 본다.

import { randomBytes } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import { CFB } from "xlsx";
import { checkMaterialFile } from "#api/_lib/premium/materialFile.js";

const MiB = 1024 * 1024;

const bytes = (head: string | number[], length = 64) => {
  const file = Buffer.alloc(length);
  Buffer.from(head as string).copy(file);
  return file;
};

const pdf = (length?: number) => bytes("%PDF-1.7", length);
const png = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpeg = bytes([0xff, 0xd8, 0xff, 0xe0]);
const gif = bytes("GIF89a");
const webp = bytes("RIFF\0\0\0\0WEBPVP8 ");

describe("이미지와 PDF", () => {
  test.each([
    ["a.pdf", pdf()],
    ["a.PNG", png],
    ["a.jpg", jpeg],
    ["a.jpeg", jpeg],
    ["a.gif", gif],
    ["a.webp", webp],
  ])("%s 는 머리 바이트가 맞으면 통과한다", (name, file) => {
    expect(checkMaterialFile("안내문", name, file)).toBeNull();
    expect(checkMaterialFile("정기", name, file)).toBeNull();
  });

  test.each([
    ["확장자만 pdf 로 바꾼 png", "a.pdf", png],
    ["확장자만 png 로 바꾼 jpeg", "a.png", jpeg],
    ["내용이 글자인 jpg", "a.jpg", bytes("hello")],
    ["빈 파일", "a.pdf", Buffer.alloc(0)],
    ["확장자 없음", "pdf", pdf()],
    ["받지 않는 svg", "a.svg", bytes("<svg>")],
    ["받지 않는 zip", "a.zip", bytes("PK\x03\x04")],
    ["받지 않는 hwpx", "a.hwpx", bytes("PK\x03\x04")],
  ])("%s 은 형식으로 거절한다", (_label, name, file) => {
    expect(checkMaterialFile("안내문", name, file)).toBe("type");
  });
});

describe("크기 한도", () => {
  test.each([
    ["안내문", 20 * MiB],
    ["정기", 50 * MiB],
    ["옵션", 50 * MiB],
  ] as const)(
    "%s 는 %d 바이트까지 받고 1바이트 넘으면 거절한다",
    (kind, max) => {
      expect(checkMaterialFile(kind, "a.pdf", pdf(max))).toBeNull();
      expect(checkMaterialFile(kind, "a.pdf", pdf(max + 1))).toBe("size");
    },
  );
});

/** SheetJS 의 복합 파일 작성기로 만든다. 스트림 경로는 루트 기준이다. */
const compound = (streams: Record<string, Buffer>) => {
  const container = CFB.utils.cfb_new();
  for (const [path, content] of Object.entries(streams)) {
    CFB.utils.cfb_add(container, path, content);
  }
  return Buffer.from(CFB.write(container, { type: "buffer" }) as Uint8Array);
};

const hwpHeader = bytes("HWP Document File", 256);
const hwp = compound({ FileHeader: hwpHeader });
const doc = compound({ WordDocument: bytes([0xec, 0xa5], 8192) });

/** 512바이트 헤더의 4바이트 칸을 바꾼 사본. */
const patched = (file: Buffer, offset: number, value: number) => {
  const copy = Buffer.from(file);
  copy.writeUInt32LE(value, offset);
  return copy;
};

describe("HWP 와 DOC(복합 파일)", () => {
  test("FileHeader 서명이 있는 hwp 와 WordDocument 스트림이 있는 doc 은 통과한다", () => {
    expect(checkMaterialFile("안내문", "a.hwp", hwp)).toBeNull();
    expect(checkMaterialFile("옵션", "a.doc", doc)).toBeNull();
  });

  test("DIFAT 섹터를 쓰는 큰 doc 도 읽는다", () => {
    const large = compound({
      Data: Buffer.alloc(9 * MiB, 1),
      WordDocument: bytes([0xec, 0xa5], 8192),
    });
    expect(large.readUInt32LE(72)).toBeGreaterThan(0);
    expect(checkMaterialFile("정기", "a.doc", large)).toBeNull();
  });

  test.each([
    ["HWP 를 doc 으로 바꾼 파일", "a.doc", hwp],
    ["DOC 를 hwp 로 바꾼 파일", "a.hwp", doc],
    [
      "서명이 다른 FileHeader",
      "a.hwp",
      compound({ FileHeader: bytes("x", 256) }),
    ],
    [
      "하위 저장소에만 있는 WordDocument",
      "a.doc",
      compound({ "Pool/WordDocument": bytes("x", 8192) }),
    ],
    ["확장자만 hwp 인 pdf", "a.hwp", pdf()],
  ])("%s 은 거절한다", (_label, name, file) => {
    expect(checkMaterialFile("안내문", name, file)).toBe("type");
  });

  // 헤더 칸: 30 섹터 크기, 44 FAT 섹터 수, 48 첫 디렉터리 섹터, 76 첫 FAT 섹터 번호.
  const fatOffset = (doc.readUInt32LE(76) + 1) * 512;
  const directory = doc.readUInt32LE(48);
  test.each([
    ["서명만 있는 파일", doc.subarray(0, 8)],
    ["헤더에서 잘린 파일", doc.subarray(0, 100)],
    ["중간에서 잘린 파일", doc.subarray(0, 1024)],
    ["섹터 크기가 엉뚱한 파일", patched(doc, 30, 31)],
    ["FAT 섹터 수가 파일보다 큰 파일", patched(doc, 44, 0xffffffff)],
    ["디렉터리 위치가 범위 밖인 파일", patched(doc, 48, 0x00ffffff)],
    [
      "디렉터리 사슬이 자기를 가리키는 파일",
      patched(doc, fatOffset + directory * 4, directory),
    ],
  ])("깨진 복합 파일(%s)은 끝없이 돌지 않고 거절한다", (_label, file) => {
    expect(checkMaterialFile("안내문", "a.doc", file)).toBe("type");
  });

  test("형제 노드가 서로를 가리키는 디렉터리도 거절한다", () => {
    const loop = Buffer.from(doc);
    const root = (directory + 1) * 512;
    const child = loop.readUInt32LE(root + 76);
    // 첫 디렉터리 섹터의 모든 항목이 이름을 잃고 형제로 첫 자식을 가리킨다.
    for (let id = 1; id < 4; id++) {
      const entry = root + id * 128;
      loop.writeUInt16LE(0, entry + 64);
      loop.writeUInt32LE(child, entry + 68);
      loop.writeUInt32LE(child, entry + 72);
    }
    expect(checkMaterialFile("안내문", "a.doc", loop)).toBe("type");
  });
});

/** 중앙 디렉터리의 적힌 풀린 크기는 declared 로 속일 수 있다. */
const zip = (
  entries: [name: string, content: Buffer | string][],
  declared?: number,
) => {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const raw = Buffer.from(content);
    const data = deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(declared ?? raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(8, 10);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt32LE(declared ?? raw.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(offset, 42);
    locals.push(local, Buffer.from(name), data);
    central.push(header, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
};

const TYPES: [string, string] = ["[Content_Types].xml", "<Types/>"];
const BODY: [string, string] = ["word/document.xml", "<document/>"];
const PARTS = [TYPES, BODY];
const docx = zip(PARTS);
const filler = (count: number): [string, string][] =>
  Array.from({ length: count }, (_, i) => [`word/${i}.xml`, ""]);

describe("DOCX", () => {
  test("두 파트가 있는 zip 은 안내문에서만 통과한다", () => {
    expect(checkMaterialFile("안내문", "a.docx", docx)).toBeNull();
    expect(checkMaterialFile("정기", "a.docx", docx)).toBe("type");
  });

  test.each([
    ["DOC 를 docx 로 바꾼 파일", doc],
    ["word/document.xml 이 없는 zip", zip([TYPES])],
    ["[Content_Types].xml 이 없는 zip", zip([BODY])],
    ["파일이 1000개를 넘는 zip", zip([...PARTS, ...filler(999)])],
  ])("%s 은 거절한다", (_label, file) => {
    expect(checkMaterialFile("안내문", "a.docx", file)).toBe("type");
  });

  test("여러 항목이 같은 압축 조각을 가리키면 풀기 전에 거절한다", () => {
    const base = zip([...PARTS, ["a", randomBytes(10 * 1024)]]);
    const end = base.length - 22;
    const size = base.readUInt32LE(end + 12);
    // 마지막 항목 "a" 의 중앙 디렉터리 기록(46바이트와 이름 1바이트)을 되풀이한다.
    const record = base.subarray(end - 47, end);
    const tail = Buffer.from(base.subarray(end));
    tail.writeUInt32LE(size + record.length * 500, 12);
    const file = Buffer.concat([
      base.subarray(0, end),
      ...Array.from({ length: 500 }, () => record),
      tail,
    ]);
    expect(checkMaterialFile("안내문", "a.docx", file)).toBe("type");
  });

  test("파일 1000개까지는 받는다", () => {
    const file = zip([...PARTS, ...filler(998)]);
    expect(checkMaterialFile("안내문", "a.docx", file)).toBeNull();
  });

  const half = Buffer.alloc(50 * MiB);

  test("풀린 크기 합계 100MiB 까지는 받는다", () => {
    const rest = Buffer.alloc(50 * MiB - "<Types/><document/>".length);
    const file = zip([...PARTS, ["a", half], ["b", rest]]);
    expect(checkMaterialFile("안내문", "a.docx", file)).toBeNull();
  });

  test.each([
    ["정직하게", undefined],
    ["작다고 속여", 10],
  ])(
    "풀면 100MiB 를 넘는 docx 는 크기를 %s 적어도 거절한다",
    (_label, declared) => {
      const file = zip([...PARTS, ["a", half], ["b", half]], declared);
      expect(file.length).toBeLessThan(MiB);
      expect(checkMaterialFile("안내문", "a.docx", file)).toBe("type");
    },
  );

  const end = docx.length - 22;
  const directoryAt = docx.readUInt32LE(end + 16);
  test.each([
    ["서명만 있는 파일", docx.subarray(0, 4)],
    ["끝이 잘린 파일", docx.subarray(0, end)],
    ["디렉터리 위치가 범위 밖", patched(docx, end + 16, 0x00ffffff)],
    ["디렉터리 크기가 범위 밖", patched(docx, end + 12, 0x00ffffff)],
    ["항목 위치가 범위 밖", patched(docx, directoryAt + 42, 0x00ffffff)],
    ["압축 크기가 범위 밖", patched(docx, directoryAt + 20, 0x00ffffff)],
    ["압축 내용이 깨짐", patched(docx, 30 + TYPES[0].length, 0xffffffff)],
    ["모르는 압축 방식", patched(docx, directoryAt + 10, 99)],
  ])("깨진 zip(%s)은 거절한다", (_label, file) => {
    expect(checkMaterialFile("안내문", "a.docx", file)).toBe("type");
  });
});
