// 올린 파일의 내용 확인. 확장자나 Content-Type 이 아니라 파일 바이트를 본다.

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
