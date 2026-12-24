import { fiveScaleToNine } from "#core/diagnosis/gradeScale.js";
import { middleScoreToFive } from "#core/goal/calc/middleScoreToFive.js";

/** 중학교 원점수(0~100)를 5등급제로 바꾼 뒤 9등급 환산값으로 바꾼다. 값이 없으면 null. */
export function middleScoreToNine(raw: number | null): number | null {
  return fiveScaleToNine(middleScoreToFive(raw));
}
