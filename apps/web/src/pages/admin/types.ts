import type { REVIEW_STALE_MONTHS } from "@winning/shared/sections/contract.js";

// CONFIGS 필드/컬럼이 공유하는 select 옵션 형태 — 문자열 그대로거나 {value,label}.
export type FieldOption = string | { value: string; label: string };

export interface BooleanLabels {
  on: string;
  off: string;
}

// multiSelect 가 서버에 묻는 값. q 는 이름 검색, ids 는 저장된 값의 이름 조회다.
export type OptionSearch = { q: string } | { ids: string[] };

// 목록 상단 드롭다운 필터. options 가 없으면 불러온 행의 값에서 선택지를 만든다.
export interface ListFilter {
  key: string;
  allLabel: string;
  options: { value: string; label: string }[];
}

export type ReviewStaleMonths = (typeof REVIEW_STALE_MONTHS)[number];
