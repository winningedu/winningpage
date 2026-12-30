import { describe, expect, test } from "vitest";
import { PREMIUM_ITEMS } from "#shared/premium/items.js";

describe("PREMIUM_ITEMS", () => {
  test("정기 3종은 내신결과 상담 4회차, 연간 성장결과와 첨삭 결과 1회차다", () => {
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
      ["첨삭 결과", ["첨삭 결과"]],
    ]);
  });

  test("첨삭 결과는 맨 끝이고 고3 조건 없이 자료함에만 나오는 정기 항목이다", () => {
    expect(PREMIUM_ITEMS.at(-1)).toEqual({
      item: "첨삭 결과",
      name: "첨삭 결과",
      kind: "정기",
      rounds: ["첨삭 결과"],
      grade3Only: false,
      libraryOnly: true,
    });
    expect(
      PREMIUM_ITEMS.filter((entry) => entry.libraryOnly).map(
        (entry) => entry.item,
      ),
    ).toEqual(["첨삭 결과"]);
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
