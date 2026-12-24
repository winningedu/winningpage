import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import { describe, expect, test } from "vitest";

describe("PREMIUM_ITEMS", () => {
  test("정기 2종은 내신결과 상담 4회차와 연간 성장결과 1회차다", () => {
    expect(
      PREMIUM_ITEMS.filter((entry) => entry.kind === "정기").map(
        ({ item, rounds }) => [item, rounds],
      ),
    ).toEqual([
      [
        "내신결과 상담",
        [
          "1학기 중간고사 결과 상담",
          "1학기 기말고사 결과 상담",
          "2학기 중간고사 결과 상담",
          "2학기 기말고사 결과 상담",
        ],
      ],
      ["연간 성장결과", ["연간 성장결과"]],
    ]);
  });

  test("옵션 4종은 회차가 1개이고 미술활동보고서만 고3 조건이 없다", () => {
    expect(
      PREMIUM_ITEMS.filter((entry) => entry.kind === "옵션").map(
        ({ item, name, rounds, grade3Only }) => [
          item,
          name,
          rounds.length,
          grade3Only,
        ],
      ),
    ).toEqual([
      ["수시카드 리포트", "수시카드 리포트", 1, true],
      ["수시면접", "수시면접", 1, true],
      ["자기소개서", "자기소개서(과기원, 사관학교)", 1, true],
      ["미술활동보고서", "미술활동보고서", 1, false],
    ]);
  });
});
