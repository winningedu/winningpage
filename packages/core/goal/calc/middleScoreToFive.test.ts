import { describe, expect, it } from "vitest";
import { middleScoreToFive } from "#core/goal/calc/middleScoreToFive.js";

// 원본 환산표(60~100점)의 41행. index = 원점수 - 60
const TABLE = [
  5.0, 4.9, 4.8, 4.8, 4.7, 4.6, 4.5, 4.4, 4.3, 4.1, 4.0, 3.9, 3.8, 3.7, 3.6,
  3.5, 3.4, 3.3, 3.2, 3.1, 3.0, 2.9, 2.8, 2.6, 2.5, 2.4, 2.3, 2.2, 2.2, 2.1,
  2.0, 1.9, 1.8, 1.7, 1.6, 1.5, 1.4, 1.3, 1.3, 1.2, 1.2,
];

describe("middleScoreToFive", () => {
  it("원본 환산표는 41행이다", () => {
    expect(TABLE).toHaveLength(41);
  });

  it.each(TABLE.map((grade, index) => [60 + index, grade]))(
    "%d점은 %d등급이다",
    (score, grade) => {
      expect(middleScoreToFive(score)).toBe(grade);
    },
  );

  it.each([
    [0, 5.0],
    [59, 5.0],
    [59.4, 5.0],
    [59.5, 5.0],
    [87.5, 2.2],
    [100, 1.2],
  ])("%d점은 %d등급이다", (score, grade) => {
    expect(middleScoreToFive(score)).toBe(grade);
  });

  it.each([-1, 100.1, null, Number.NaN, Number.POSITIVE_INFINITY])(
    "%s 는 환산하지 않는다",
    (score) => {
      expect(middleScoreToFive(score)).toBeNull();
    },
  );

  it("점수가 높아질수록 등급이 나빠지지 않는다", () => {
    for (let score = 1; score <= 100; score += 1) {
      expect(middleScoreToFive(score)).toBeLessThanOrEqual(
        middleScoreToFive(score - 1) as number,
      );
    }
  });
});
