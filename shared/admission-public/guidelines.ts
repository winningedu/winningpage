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

/**
 * GET /api/admission/guideline-resource?id=&columns=a,b : 모달이 연 셀 하나의 본문. 열 이름만 받는다(식별자 형식 밖은 400).
 * 본문 열은 크므로 호출한 쪽이 필요한 열만 고른다(select('*') 는 5 MB 넘는 응답으로 timeout 이 났던 전례가 있다).
 */
export const guidelineResourceQuery = z.object({
  id: z.string().min(1),
  columns: z.string().regex(/^[a-z][a-z0-9_]*(,[a-z][a-z0-9_]*){0,15}$/),
});

export const guidelineResourceResponse = z.object({
  item: z.record(z.string(), z.unknown()),
});
