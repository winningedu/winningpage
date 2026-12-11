import type { REVIEW_STALE_MONTH_OPTIONS } from "@/pages/admin/knowledge/review/cycle";

// CONFIGS 필드/컬럼이 공유하는 select 옵션 형태 — 문자열 그대로거나 {value,label}.
export type FieldOption = string | { value: string; label: string };

// 목록 상단 드롭다운 필터. options 가 없으면 불러온 행의 값에서 선택지를 만든다.
export interface ListFilter {
  key: string;
  allLabel: string;
  options?: { value: string; label: string }[];
}

export type ReviewStaleMonths = (typeof REVIEW_STALE_MONTH_OPTIONS)[number];
