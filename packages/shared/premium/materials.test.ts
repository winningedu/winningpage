import { describe, expect, test } from "vitest";
import { STUDENT_RECORD_NAME_MESSAGE } from "#shared/common/studentRecord.js";
import { PREMIUM_GUIDE_ITEM } from "#shared/premium/items.js";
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

describe("premiumMaterialCreateSchema 의 항목", () => {
  test("안내문은 안내문 항목 값만 받는다", () => {
    const guide = { kind: "안내문", roundId: null };
    expect(PREMIUM_GUIDE_ITEM).toBe("학교");
    expect(accepts({ ...guide, item: PREMIUM_GUIDE_ITEM })).toBe(true);
    expect(accepts({ ...guide, item: "수시면접" })).toBe(false);
  });

  test("정기와 옵션은 안내문 항목 값을 받지 않는다", () => {
    for (const kind of ["정기", "옵션"])
      expect(accepts({ kind, item: PREMIUM_GUIDE_ITEM, roundId })).toBe(false);
    expect(accepts({ kind: "옵션", item: "수시면접", roundId })).toBe(true);
  });
});

describe("자료 파일 이름", () => {
  const guide = { kind: "안내문", roundId: null, item: PREMIUM_GUIDE_ITEM };
  const uploadUrl = (fileName: string) =>
    premiumUploadUrlRequestSchema.safeParse({ fileName }).success;

  // 제어 문자, 글자 방향을 바꾸는 문자, 경로 구분자.
  test.each([
    0x00, 0x09, 0x0a, 0x1f, 0x7f, 0x85, 0x202a, 0x202e, 0x2066, 0x2069, 0x200e,
    0x200f, 0x061c, 0x2f, 0x5c,
  ])("문자 코드 %d 가 든 이름은 거절한다", (code) => {
    const fileName = `a${String.fromCharCode(code)}b.pdf`;
    expect(accepts({ ...guide, fileName })).toBe(false);
    expect(uploadUrl(fileName)).toBe(false);
  });

  test("풀어 쓴(NFD) 한글 이름은 받는다", () => {
    const fileName = "면접 안내 (최종).pdf".normalize("NFD");
    expect(accepts({ ...guide, fileName })).toBe(true);
    expect(uploadUrl(fileName)).toBe(true);
  });
});

describe("파일 이름의 서로게이트와 정규화", () => {
  const guide = { kind: "안내문", roundId: null, item: PREMIUM_GUIDE_ITEM };

  test.each(["\ud800", "\udc00"])(
    "짝 없는 서로게이트 %j 가 든 이름은 거절한다",
    (lone) => {
      const fileName = `a${lone}b.pdf`;
      expect(accepts({ ...guide, fileName })).toBe(false);
      expect(
        premiumUploadUrlRequestSchema.safeParse({ fileName }).success,
      ).toBe(false);
    },
  );

  test("짝 있는 서로게이트(그림 글자)는 받는다", () => {
    expect(accepts({ ...guide, fileName: "a\ud83d\ude00.pdf" })).toBe(true);
  });

  test("풀어 쓴(NFD) 이름은 NFC 로 바꿔 돌려준다", () => {
    const fileName = "면접 안내.pdf";
    const nfd = fileName.normalize("NFD");
    expect(
      premiumUploadUrlRequestSchema.parse({ fileName: nfd }).fileName,
    ).toBe(fileName);
    expect(
      premiumMaterialCreateSchema.parse({ ...body, ...guide, fileName: nfd })
        .fileName,
    ).toBe(fileName);
  });
});

describe("검증 문구", () => {
  const messagesOf = (value: object) =>
    premiumMaterialCreateSchema
      .safeParse({ ...body, ...value })
      .error?.issues.map((issue) => issue.message);
  const guide = { kind: "안내문", roundId: null, item: PREMIUM_GUIDE_ITEM };

  test("해요체다", () => {
    expect(messagesOf({ ...guide, fileName: "a/b.pdf" })).toEqual([
      "파일 이름을 확인해 주세요.",
    ]);
    expect(messagesOf({ ...guide, roundId })).toEqual([
      "회차를 확인해 주세요.",
    ]);
    expect(messagesOf({ ...guide, item: "수시면접" })).toEqual([
      "항목의 종류를 확인해 주세요.",
    ]);
  });
});

describe("학교생활기록부 파일 이름", () => {
  const guide = { kind: "안내문", roundId: null, item: PREMIUM_GUIDE_ITEM };
  const messagesOf = (fileName: string) =>
    [
      premiumUploadUrlRequestSchema.safeParse({ fileName }),
      premiumMaterialCreateSchema.safeParse({ ...body, ...guide, fileName }),
    ].map((result) => result.error?.issues.map((issue) => issue.message));

  test.each(["학교생활기록부.pdf", "3학년 생기부.pdf".normalize("NFD")])(
    "%s 는 두 요청 모두 거절한다",
    (fileName) => {
      expect(messagesOf(fileName)).toEqual([
        [STUDENT_RECORD_NAME_MESSAGE],
        [STUDENT_RECORD_NAME_MESSAGE],
      ]);
    },
  );

  test("보통 이름은 두 요청 모두 받는다", () => {
    expect(messagesOf("자기소개서 첨삭.pdf")).toEqual([undefined, undefined]);
  });
});
