import { describe, expect, test } from "vitest";
import {
  premiumMaterialCreateSchema,
  premiumUploadUrlRequestSchema,
} from "#shared/premium/materials.js";

const body = {
  studentId: "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11",
  fileName: "a.pdf",
  tempName: "t.pdf",
};
const roundId = "11111111-1111-4111-8111-111111111111";
const accepts = (value: object) =>
  premiumMaterialCreateSchema.safeParse({ ...body, ...value }).success;

describe("자료 파일 이름", () => {
  const report = { kind: "옵션", item: "수시면접", roundId };
  const uploadUrl = (fileName: string) =>
    premiumUploadUrlRequestSchema.safeParse({ fileName }).success;

  // 제어 문자, 글자 방향을 바꾸는 문자, 경로 구분자.
  test.each([
    0x00, 0x09, 0x0a, 0x1f, 0x7f, 0x85, 0x202a, 0x202e, 0x2066, 0x2069, 0x200e,
    0x200f, 0x061c, 0x2f, 0x5c,
  ])("문자 코드 %d 가 든 이름은 거절한다", (code) => {
    const fileName = `a${String.fromCharCode(code)}b.pdf`;
    expect(accepts({ ...report, fileName })).toBe(false);
    expect(uploadUrl(fileName)).toBe(false);
  });

  test("풀어 쓴(NFD) 한글 이름은 받는다", () => {
    const fileName = "면접 안내 (최종).pdf".normalize("NFD");
    expect(accepts({ ...report, fileName })).toBe(true);
    expect(uploadUrl(fileName)).toBe(true);
  });
});
