// 합격사례와 입시정보 게시글 읽기 계약(admission_posts, 합격률, 대학 로고, 특목고 사례). 읽기 정책은 활성 행만 anon 에 준다.

import { z } from "zod";

export type CaseCategory = "susi" | "jungsi";

export const CASE_CATEGORIES: CaseCategory[] = ["susi", "jungsi"];

// admission_posts 행. id 는 bigint PK 다(uuid 가 아니다).
export interface AdmissionPostRow {
  id: number;
  category: CaseCategory | string;
  image_urls?: unknown;
  image_url?: string | null;
  [key: string]: unknown;
}

export interface AcceptanceRateRow {
  year: number;
  rate: number;
  [key: string]: unknown;
}

export interface AdmissionCaseLogoRow {
  id: string;
  name: string;
  logo_url: string;
  display_height_rem: number | null;
  opacity: number | null;
  sort_order: number | null;
  row_no?: number;
}

export interface SpecialHighschoolCaseRow {
  school_type?: string;
  [key: string]: unknown;
}

export const HERO_SCOPE_KEYS = ["susi-jungsi", "special-highschool"] as const;

/** GET /api/board/admission-cases. category 가 없으면 수시와 정시를 함께 준다. */
export const admissionCasesQuery = z.object({
  category: z.string().min(1).optional(),
});

export const admissionCasesResponse = z.object({
  items: z.array(z.custom<AdmissionPostRow>()),
});

/** GET /api/board/admission-case?id= */
export const admissionCaseQuery = z.object({
  id: z.coerce.number().int().positive(),
});

export const admissionCaseResponse = z.object({
  item: z.custom<AdmissionPostRow>(),
});

/** GET /api/board/acceptance-rates?scope=. 모르는 scope 는 기본 scope 로 읽는다. */
export const acceptanceRatesQuery = z.object({
  scope: z.string().min(1).optional(),
});

export const acceptanceRatesResponse = z.object({
  items: z.array(z.custom<AcceptanceRateRow>()),
});

/** GET /api/board/admission-case-logos */
export const admissionCaseLogosResponse = z.object({
  items: z.array(z.custom<AdmissionCaseLogoRow>()),
});

/** GET /api/board/special-highschool-cases */
export const specialHighschoolCasesResponse = z.object({
  items: z.array(z.custom<SpecialHighschoolCaseRow>()),
});
