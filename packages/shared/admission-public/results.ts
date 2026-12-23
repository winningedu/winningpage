// 입결정보(/admission/results) 읽기 계약. 읽기 정책 "Public read admission results", "Public read trending departments" 는 활성 행만 anon 에 준다.
// 두 인덱스 뷰는 security_invoker 라 같은 정책을 따른다. 집계 뷰라 생성 타입이 group by 열도 nullable 로 낸다.
// /api/diagnosis/admission-* 는 대학 키와 이름만 줘서(dept_count, tracks 가 없다) 재사용하지 않는다.

import { z } from "zod";

export type UniversityIndexRow = z.output<typeof universityIndexRowSchema>;
export type DepartmentIndexRow = z.output<typeof departmentIndexRowSchema>;
export type TrendingDepartmentRow = z.output<
  typeof trendingDepartmentRowSchema
>;

const universityIndexRowSchema = z.looseObject({
  university_key: z.string().nullable(),
  university_name: z.string().nullable(),
  dept_count: z.number().nullable(),
});

const departmentIndexRowSchema = z.looseObject({
  department_key: z.string().nullable(),
  department_name: z.string().nullable(),
  tracks: z.array(z.string()).nullable(),
});

const trendingDepartmentRowSchema = z.looseObject({
  university_name: z.string(),
  department_name: z.string(),
  university_key: z.string().nullable(),
  department_key: z.string().nullable(),
  logo_url: z.string().nullable(),
});

/** GET /api/admission/result-universities */
export const resultUniversitiesResponse = z.object({
  items: z.array(universityIndexRowSchema),
});

/** GET /api/admission/result-departments?universityKey= */
export const resultDepartmentsQuery = z.object({
  universityKey: z.string().min(1),
});

export const resultDepartmentsResponse = z.object({
  items: z.array(departmentIndexRowSchema),
});

/** GET /api/admission/result-rows?universityKey=&departmentKey=&years=2024,2025. years 는 표 연도 축이다. */
export const resultRowsQuery = z.object({
  universityKey: z.string().min(1),
  departmentKey: z.string().min(1),
  years: z
    .string()
    .regex(/^\d{4}(,\d{4})*$/)
    .transform((value) => value.split(",").map(Number)),
});

/** 상세 열은 admission_results 31열 중 화면이 읽는 13열이다. 행 모양은 apps/web/src/lib/admissionResults 의 AdmissionResultRow 가 정한다. */
export const resultRowsResponse = z.object({
  items: z.array(z.record(z.string(), z.unknown())),
});

/** GET /api/admission/result-trending?limit= */
export const resultTrendingQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(12),
});

export const resultTrendingResponse = z.object({
  items: z.array(trendingDepartmentRowSchema),
});
