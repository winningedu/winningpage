import { isUsableNumber, roundHalfUp } from "#core/diagnosis/gradeScale.js";

const MIDDLE_TABLE_MIN_SCORE = 60;
const MIDDLE_MAX_SCORE = 100;
// 표 아래(60점 미만)는 5등급제의 가장 낮은 등급이다.
const BELOW_TABLE_GRADE = 5.0;

/**
 * 중학교 원점수(60~100, 1점 단위)를 고등학교 5등급제 환산등급으로 바꾼다.
 * 출처: 중학교_원점수_고등학교_5등급제_환산표_60~100.xlsx (위닝에듀, 2026-12-22).
 * index = 원점수 - 60
 */
// biome-ignore format: 원본 표와 눈으로 대조하도록 10점을 한 행에 둔다.
const MIDDLE_TO_FIVE = [
  5.0, 4.9, 4.8, 4.8, 4.7, 4.6, 4.5, 4.4, 4.3, 4.1, // 60~69
  4.0, 3.9, 3.8, 3.7, 3.6, 3.5, 3.4, 3.3, 3.2, 3.1, // 70~79
  3.0, 2.9, 2.8, 2.6, 2.5, 2.4, 2.3, 2.2, 2.2, 2.1, // 80~89
  2.0, 1.9, 1.8, 1.7, 1.6, 1.5, 1.4, 1.3, 1.3, 1.2, // 90~99
  1.2, // 100
];

/** 0~100 밖이거나 값이 없으면 null. 반올림한 점수가 60 미만이면 5등급. */
export function middleScoreToFive(raw: number | null): number | null {
  if (!isUsableNumber(raw) || raw < 0 || raw > MIDDLE_MAX_SCORE) return null;
  const score = roundHalfUp(raw);
  if (score < MIDDLE_TABLE_MIN_SCORE) return BELOW_TABLE_GRADE;
  return MIDDLE_TO_FIVE[score - MIDDLE_TABLE_MIN_SCORE] ?? null;
}
