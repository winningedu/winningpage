// PATCH /api/console/students/enrollment 계약(W6b 학생 정보 편집, W12 미배정 배치, W13b 직접 변경). 학적(학년, 학급, 번호)을 고친다.
// 비우려면 grade, classId, number 에 null 을 명시해야 한다(키를 빠뜨려 값이 지워지는 일을 막는다).
// 서버 오류 code: NUMBER_TAKEN(409, occupant 확장), VERSION_CONFLICT(409), ALREADY_ASSIGNED(409), NOT_FOUND(404) 와 학적 RPC 가 정한 나머지.

import { z } from "zod";
import { SCHOOL_GRADES } from "#shared/common/grades.js";

// 값은 student_enrollments 의 grade, number CHECK 와 같다(packages/core/console/enrollmentInput.ts 의 ENROLLMENT_GRADES 와 같은 목록).
export const ENROLLMENT_REASONS = [
  "auto",
  "promotion",
  "class_change",
  "number_change",
  "transfer",
  "correction",
] as const;

export const enrollmentGradeSchema = z.enum(SCHOOL_GRADES);

export const enrollmentRequestSchema = z.object({
  studentId: z.string().min(1),
  expectedVersion: z.number().int(),
  grade: enrollmentGradeSchema.nullable(),
  classId: z.string().min(1).nullable(),
  number: z.number().int().min(1).max(99).nullable(),
  reason: z.enum(ENROLLMENT_REASONS).nullish(),
  applyYear: z.number().int().nullish(),
});

export const enrollmentResponseSchema = z.object({
  enrollmentId: z.string(),
  version: z.number(),
});
