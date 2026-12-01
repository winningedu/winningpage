// 설문 응답 중의 상태: v3 답 필드와 입력 중인 값. renewalSurvey 판정 함수, 설문 문항 목록, 스텝 페이지가 함께 쓴다.
export type SurveyDraft = Readonly<Record<string, unknown>>;
