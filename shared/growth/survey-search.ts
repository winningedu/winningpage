// 성장설계 학생 조사의 학과, 대학 검색 계약. GET /api/growth/survey-search 의 쿼리와 응답 스키마.
// 검색 소스는 입시 결과 색인 뷰(admission_result_department_index, admission_result_university_index)다.

import { z } from "zod";

export type SurveySearchKind = "department" | "university";

export const SURVEY_SEARCH_TERM_MAX = 100;

export const surveySearchQuery = z.object({
  kind: z.enum(["department", "university"] satisfies SurveySearchKind[]),
  term: z.string().max(SURVEY_SEARCH_TERM_MAX),
});

/** 화면에 보일 이름. 중복과 빈 값은 서버가 걷고 등장 순서를 지킨다. */
export const surveySearchResponse = z.object({ items: z.array(z.string()) });
