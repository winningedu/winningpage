// 목표 대학 검색(goal_university_cuts) 읽기 계약. 정책 goal_university_cuts_public_read 는 활성 행만 anon 에 준다.
// cut_type 은 normal 로 고정한다(대학, 학과 집합이 normal 과 special 이 같아 중복만 줄인다).

import { z } from "zod";

export type UniversityCutRow = z.output<typeof universityCutRowSchema>;

export const UNIVERSITY_SEARCH_LIMIT = 500;
export const UNIVERSITY_DEPARTMENTS_LIMIT = 300;

const universityCutRowSchema = z.object({
  university_name: z.string().nullable(),
  department_name: z.string().nullable(),
});

/** GET /api/admission/university-search?term= : 대학명 부분 일치. */
export const universitySearchQuery = z.object({
  term: z.string().trim().min(1),
});

export const universitySearchResponse = z.object({
  items: z.array(universityCutRowSchema),
});

/** GET /api/admission/university-departments?name= : 대학명 정확 일치의 학과 이름. */
export const universityDepartmentsQuery = z.object({
  name: z.string().trim().min(1),
});

export const universityDepartmentsResponse = z.object({
  items: z.array(z.string()),
});
