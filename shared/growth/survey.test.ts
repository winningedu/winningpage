import { describe, expect, test } from "vitest";
import { surveyPostBody } from "#shared/growth/survey.js";

const ID = "0b6f3c2e-5d1a-4c3b-8a9e-1f2d3c4b5a69";

describe("surveyPostBody", () => {
  test("reportId 없이 answers 만 있어도 통과한다", () => {
    expect(surveyPostBody.parse({ answers: { q1: "최근 일" } })).toEqual({
      answers: { q1: "최근 일" },
    });
  });

  test("reportId 앞뒤 공백은 지우고 uuid 만 받는다", () => {
    expect(
      surveyPostBody.parse({ reportId: ` ${ID} `, answers: {} }).reportId,
    ).toBe(ID);
    expect(
      surveyPostBody.safeParse({ reportId: "not-a-uuid", answers: {} }).success,
    ).toBe(false);
  });

  test("answers 가 객체가 아니면 거절한다", () => {
    for (const bad of [{}, null, { answers: 1 }, { answers: [] }]) {
      expect(surveyPostBody.safeParse(bad).success).toBe(false);
    }
  });
});
