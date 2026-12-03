// 대입모집요강(/admission/guidelines) 읽기 계약. 읽기 정책 admission_universities_public_read, admission_university_resources_public_read 는 활성 행만 anon 에 준다.
// 목록 뷰 admission_university_resource_index 는 security_invoker 라 같은 정책을 따른다.

import { z } from "zod";

export type GuidelineUniversityRow = z.output<
  typeof guidelineUniversityRowSchema
>;

const guidelineUniversityRowSchema = z.object({
  created_at: z.string().nullable(),
  id: z.string(),
  is_active: z.boolean().nullable(),
  name: z.string(),
  region: z.string(),
  sort_order: z.number().nullable(),
  special_group: z.string().nullable(),
  updated_at: z.string().nullable(),
});

/** GET /api/admission/guideline-universities */
export const guidelineUniversitiesResponse = z.object({
  items: z.array(guidelineUniversityRowSchema),
});

/** GET /api/admission/guideline-resource-index?year= : 본문 없이 has_* 불리언만 든 가벼운 뷰. */
export const guidelineResourceIndexQuery = z.object({
  year: z.coerce.number().int(),
});

export const guidelineResourceIndexResponse = z.object({
  items: z.array(z.record(z.string(), z.unknown())),
});

const GUIDELINE_SECTION_KEYS = [
  "previous_year_changes",
  "selection_method",
  "minimum_requirements",
  "exam_schedule",
  "school_record_method",
  "recruitment_quota",
] as const;

/**
 * 공개 화면이 모달에서 보여 주는 열만 연다: 식별자, 여섯 칸의 원문, *_html, *_json, 링크 두 개.
 * memo, source_name, source_version, detail_status 같은 운영 열은 받지 않는다(400).
 */
const GUIDELINE_RESOURCE_COLUMNS: ReadonlySet<string> = new Set([
  "id",
  ...GUIDELINE_SECTION_KEYS,
  ...GUIDELINE_SECTION_KEYS.filter((key) => key !== "recruitment_quota").map(
    (key) => `${key}_html`,
  ),
  "recruitment_result_html",
  ...GUIDELINE_SECTION_KEYS.map((key) => `${key}_json`),
  "jungsi_guideline_url",
  "official_source_url",
]);

/**
 * GET /api/admission/guideline-resource?id=&columns=a,b : 모달이 연 셀 하나의 본문. 허용 목록의 열 이름만 받는다(밖은 400).
 * 본문 열은 크므로 호출한 쪽이 필요한 열만 고른다(select('*') 는 5 MB 넘는 응답으로 timeout 이 났던 전례가 있다).
 */
export const guidelineResourceQuery = z.object({
  id: z.string().min(1),
  columns: z
    .string()
    .regex(/^[a-z][a-z0-9_]*(,[a-z][a-z0-9_]*){0,15}$/)
    .refine((columns) =>
      columns
        .split(",")
        .every((column) => GUIDELINE_RESOURCE_COLUMNS.has(column)),
    ),
});

export const guidelineResourceResponse = z.object({
  item: z.record(z.string(), z.unknown()),
});
