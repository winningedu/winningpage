// 합격사례와 입시정보 게시글 읽기 계약(admission_posts, 합격률, 대학 로고, 특목고 사례). 읽기 정책은 활성 행만 anon 에 준다.
// 행 타입은 아래 zod 스키마에서 나온다. jsonb 열(image_urls)은 저장된 값이라 다시 파싱하지 않는다(unknown, A2).

import { z } from "zod";
import { pageParam } from "#shared/common/pagination.js";

export type CaseCategory = (typeof CASE_CATEGORIES)[number];
export type SpecialHsType = (typeof SPECIAL_HS_TYPES)[number];
export type AdmissionCaseLogoRow = z.output<typeof admissionCaseLogoRowSchema>;

export const CASE_CATEGORIES = ["susi", "jungsi"] as const;
export const SPECIAL_HS_PAGE_SIZE = 10;
/** special_highschool_cases.school_type 의 CHECK 제약 값. 탭 순서다. */
export const SPECIAL_HS_TYPES = [
  "자사고",
  "외고",
  "국제고",
  "영재고",
  "과학고",
] as const;

// admission_posts 행. id 는 bigint PK 다(uuid 가 아니다). 화면이 읽는 열만 적고 나머지는 그대로 둔다.
const admissionPostRowSchema = z.looseObject({
  id: z.number(),
  category: z.string(),
  image_urls: z.unknown().exactOptional(),
  image_url: z.string().nullable().exactOptional(),
});

const acceptanceRateRowSchema = z.looseObject({
  year: z.number(),
  rate: z.number(),
});

const admissionCaseLogoRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  logo_url: z.string(),
  display_height_rem: z.number().nullable(),
  opacity: z.number().nullable(),
  sort_order: z.number().nullable(),
  row_no: z.number().exactOptional(),
});

const specialHighschoolCaseRowSchema = z.looseObject({
  id: z.union([z.string(), z.number()]),
  school_type: z.string().exactOptional(),
});

/** GET /api/board/admission-cases. category 가 없으면 수시와 정시를 함께 준다. */
export const admissionCasesQuery = z.object({
  category: z.string().min(1).optional(),
});

export const admissionCasesResponse = z.object({
  items: z.array(admissionPostRowSchema),
});

/** GET /api/board/admission-case?id= */
export const admissionCaseQuery = z.object({
  id: z.coerce.number().int().positive(),
});

export const admissionCaseResponse = z.object({
  item: admissionPostRowSchema,
});

/** GET /api/board/acceptance-rates?scope=. 모르는 scope 는 기본 scope 로 읽는다. */
export const acceptanceRatesQuery = z.object({
  scope: z.string().min(1).optional(),
});

export const acceptanceRatesResponse = z.object({
  items: z.array(acceptanceRateRowSchema),
});

/** GET /api/board/admission-case-logos */
export const admissionCaseLogosResponse = z.object({
  items: z.array(admissionCaseLogoRowSchema),
});

/** GET /api/board/special-highschool-cases?page=&type=. types 는 사례가 있는 학교 유형이다. */
export const specialHighschoolCasesQuery = z.object({
  page: pageParam,
  type: z.enum(SPECIAL_HS_TYPES).optional(),
});

export const specialHighschoolCasesResponse = z.object({
  items: z.array(specialHighschoolCaseRowSchema),
  total: z.number(),
  types: z.array(z.enum(SPECIAL_HS_TYPES)),
});
