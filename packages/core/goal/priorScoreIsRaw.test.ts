import { expect, test } from "vitest";
import { priorScoreIsRaw } from "#core/goal/priorScoreIsRaw.js";

test.each([
  ["중학교", "중3", true],
  [undefined, "중1", true],
  ["중학교", undefined, true],
  ["일반고", "고1", true],
  [undefined, "고1", true],
  ["일반고", "고2", false],
  [undefined, "고3", false],
])("학교 %s, 학년 %s 의 이전 성적이 원점수인지는 %s 다", (type, grade, raw) => {
  expect(priorScoreIsRaw(type, grade)).toBe(raw);
});
