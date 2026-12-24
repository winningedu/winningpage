import { expect, test } from "vitest";
import { middleScoreToNine } from "#core/goal/middleScoreToNine.js";

test("원점수 80 은 9등급 환산 4.78 이다", () => {
  expect(middleScoreToNine(80)).toBe(4.78);
});

test("값이 없으면 null 이다", () => {
  expect(middleScoreToNine(null)).toBeNull();
});
