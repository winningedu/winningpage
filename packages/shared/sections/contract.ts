// 섹션 엔진 API 계약. 서버(apps/api/_routes/admin/sections.ts)는 요청 스키마로 검증하고, 브라우저(apps/web/src/pages/admin/engine/api.ts)는 응답 스키마로 검증한다.
// 행 모양은 섹션마다 달라(레지스트리 apps/api/_lib/admin-sections/registry.ts) 행은 느슨하게 받고, 컬럼 규칙은 서버가 정한다.

import { z } from "zod";
import { keywordParam } from "#shared/common/keyword.js";
import { pageParam } from "#shared/common/pagination.js";

export type SectionErrorCode =
  (typeof SECTION_ERROR)[keyof typeof SECTION_ERROR];

export type SectionListQuery = z.input<typeof sectionListQuery>;
export type SectionValuesBody = z.input<typeof sectionValuesBody>;
export type SectionRow = z.output<typeof sectionRowSchema>;
export type SectionList = z.output<typeof sectionListSchema>;
export type SectionExport = z.output<typeof sectionExportSchema>;
export type SectionContact = z.output<typeof sectionContactSchema>;

/** 내보내기 시작 위치 한도(입결 43,170행의 수십 배). */
export const SECTION_EXPORT_FROM_MAX = 1_000_000;

/** 섹션 쓰기 라우트의 도메인 problem code(DB 제약 위반을 바꾼 것). 공통 코드는 packages/shared/http/codes.ts 다. */
export const SECTION_ERROR = {
  DB_UNIQUE_VIOLATION: "DB_UNIQUE_VIOLATION",
  DB_NOT_NULL_VIOLATION: "DB_NOT_NULL_VIOLATION",
  DB_CHECK_VIOLATION: "DB_CHECK_VIOLATION",
} as const;

// ---------------------------------------------------------------------------
// 요청
// ---------------------------------------------------------------------------

/** 지식 DB 「미검토만」의 기준 개월 수 선택지. */
export const REVIEW_STALE_MONTHS = [3, 6, 12] as const;
/** 기준 개월 수를 정하지 않았을 때의 값. */
export const DEFAULT_REVIEW_STALE_MONTHS = 6;

/** 목록과 내보내기가 같이 받는 조건. */
const listConditions = {
  q: keywordParam,
  // 화면 선택지(listFilter.options) 값은 가장 긴 것이 12자(cash_pending)라 50이면 넉넉하다.
  filter: z.string().max(50).optional(),
  stale: z.literal("1").optional(),
  /** 없으면 서버가 DEFAULT_REVIEW_STALE_MONTHS 로 본다. */
  months: z.coerce.number().pipe(z.literal(REVIEW_STALE_MONTHS)).optional(),
};

/** GET /api/admin/sections/:key. page 는 서버 페이지 섹션에서만 쓴다. */
export const sectionListQuery = z.object({
  page: pageParam,
  ...listConditions,
});

/** GET /api/admin/sections/:key/export. from 부터 한 덩어리를 읽는다. */
export const sectionExportQuery = z.object({
  from: z.coerce.number().int().min(0).max(SECTION_EXPORT_FROM_MAX).default(0),
  ...listConditions,
});

/** 등록(POST)과 수정(PATCH, meta) 본문. 값의 키 규칙은 서버가 섹션 레지스트리로 판정한다. */
export const sectionValuesBody = z.object({
  values: z.record(z.string(), z.unknown(), {
    error: "values 객체가 필요합니다.",
  }),
});

// ---------------------------------------------------------------------------
// 응답
// ---------------------------------------------------------------------------

/** 섹션 행 하나. 컬럼은 섹션마다 다르다. */
export const sectionRowSchema = z.record(z.string(), z.any());

export const sectionListSchema = z.object({
  items: z.array(sectionRowSchema),
  total: z.number(),
});

/** next 는 다음 from, 마지막 덩어리면 null. */
export const sectionExportSchema = z.object({
  items: z.array(sectionRowSchema),
  next: z.number().nullable(),
});

/** GET /:key/:id/contact 응답. 가릴 칸의 원본만 담는다(REV-01#16.3). */
export const sectionContactSchema = z.record(z.string(), z.string().nullable());
