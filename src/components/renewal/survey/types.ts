// 반영교과 등 단계별 선택 한 단계의 표시 데이터. CascadingSelect, SurveyQuestionList, 설문 스텝 페이지가 함께 쓴다.
export interface CascadeLevel {
  key: string;
  label?: string;
  placeholder?: string;
  options?: string[];
  loading?: boolean;
  error?: unknown;
  onRetry?: (() => void) | null;
}
