// 올린 파일의 내용 확인. 확장자나 Content-Type 이 아니라 파일 바이트를 본다.

import { describe, expect, test } from "vitest";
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
