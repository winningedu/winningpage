// 학생 조사 화면의 안내 문구. 문항 제목과 선택지는 서버도 읽으므로 packages/shared/growth-report/surveyLabels.ts 에 있다.

import { SURVEY_LABELS } from "@winning/shared/growth-report/surveyLabels.js";

export const SURVEY_QUESTION_COUNT = Object.keys(SURVEY_LABELS).length;

export const SURVEY_COPY = {
  textPlaceholder: "답을 적어 주세요",
  shortAnswerHint: "조금 더 자세히 적으면 분석이 정확해져요",
  departmentEmpty: "아직 고르지 않았어요",
  departmentPlaceholder: "학과 이름, 계열, 분야를 입력하세요",
  universitiesEmpty: "아직 고르지 않았어요",
  universitiesPlaceholder:
    "대학 이름을 고려대처럼 줄여서 입력하세요. 두 곳까지 고를 수 있어요",
  noResult: "목록에 없어요. 직접 적어 주세요.",
  addCustomDepartment: "직접 적은 학과로 추가",
  addCustomUniversity: "직접 적은 대학으로 추가",
  customDepartmentNote:
    "직접 적은 학과는 반영과목 자동 대조가 제한될 수 있어요.",
} as const;
