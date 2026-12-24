import { isMiddleStudent } from "#core/goal/calc/pipeline.js";

/** 중학생과 고1 의 이전 단계 성적은 등급이 아니라 원점수(0~100)다. */
export function priorScoreIsRaw(schoolType: unknown, grade: unknown) {
  return grade === "고1" || isMiddleStudent(schoolType, grade);
}
