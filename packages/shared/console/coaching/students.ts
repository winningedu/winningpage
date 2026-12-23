// GET /api/console/coaching/students 계약. W9 학생 고르기 목록(코칭 화면이 읽는다).

import { z } from "zod";

export type CoachingStudentsQuery = z.input<typeof coachingStudentsQuerySchema>;
export type PickerStudent = z.output<typeof pickerStudentSchema>;
export type StudentList = z.output<typeof coachingStudentsResponseSchema>;

/** q 가 있으면 실명으로 거른다(담임은 부분 일치, 그 밖에는 성과 이름 전체 일치). */
export const coachingStudentsQuerySchema = z.object({
  q: z.string().optional(),
});

export const pickerStudentSchema = z.object({
  studentId: z.string(),
  name: z.string(),
  grade: z.string(),
  groupId: z.string().nullable(),
  groupName: z.string().nullable(),
  classId: z.string(),
  className: z.string(),
  number: z.number().nullable(),
  usesDiagnosis: z.boolean(),
  usesGoal: z.boolean(),
});

export const coachingStudentsResponseSchema = z.object({
  students: z.array(pickerStudentSchema),
  /** 학습진단과 목표관리를 둘 다 쓰는 첫 학생, 없으면 첫 학생. 학생이 없으면 null. */
  defaultStudentId: z.string().nullable(),
});
