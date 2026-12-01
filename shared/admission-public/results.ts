// 입결정보(/admission/results) 읽기 계약. 읽기 정책 "Public read admission results", "Public read trending departments" 는 활성 행만 anon 에 준다.
// 두 인덱스 뷰는 security_invoker 라 같은 정책을 따른다. 집계 뷰라 생성 타입이 group by 열도 nullable 로 낸다.
// /api/diagnosis/admission-* 는 대학 키와 이름만 줘서(dept_count, tracks 가 없다) 재사용하지 않는다.

import { z } from "zod";

export interface UniversityIndexRow {
  university_key: string | null;
  university_name: string | null;
  dept_count: number | null;
  [key: string]: unknown;
}

export interface DepartmentIndexRow {
  department_key: string | null;
  department_name: string | null;
  tracks: string[] | null;
  [key: string]: unknown;
}

export interface TrendingDepartmentRow {
  university_name: string;
  department_name: string;
  university_key: string | null;
  department_key: string | null;
  logo_url: string | null;
  [key: string]: unknown;
}

/** GET /api/admission/result-universities */
export const resultUniversitiesResponse = z.object({
  items: z.array(z.custom<UniversityIndexRow>()),
});

/** GET /api/admission/result-departments?universityKey= */
export const resultDepartmentsQuery = z.object({
  universityKey: z.string().min(1),
});

export const resultDepartmentsResponse = z.object({
  items: z.array(z.custom<DepartmentIndexRow>()),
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

/** 상세 열은 admission_results 31열 중 화면이 읽는 13열이다. 행 모양은 src/lib/admissionResults 의 AdmissionResultRow 가 정한다. */
export const resultRowsResponse = z.object({
  items: z.array(z.record(z.string(), z.unknown())),
});

/** GET /api/admission/result-trending?limit= */
export const resultTrendingQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(12),
});

export const resultTrendingResponse = z.object({
  items: z.array(z.custom<TrendingDepartmentRow>()),
});
