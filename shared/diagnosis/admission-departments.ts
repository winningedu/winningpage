// GET /api/diagnosis/admission-departments?universityKey=... : 대학 하나의 학과 목록(admission_result_department_index).
// 로그인 없이 읽는다(admission-universities.ts 와 같은 이유).

import { z } from "zod";

export const admissionDepartmentsQuery = z.object({
  universityKey: z.string().min(1),
});

export const admissionDepartment = z.object({
  department_key: z.string().nullable(),
  department_name: z.string().nullable(),
});

export const admissionDepartmentsResponse = z.object({
  items: z.array(admissionDepartment),
});

export type AdmissionDepartment = z.output<typeof admissionDepartment>;
