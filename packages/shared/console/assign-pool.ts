// GET, POST /api/console/assign-pool 계약(W12 미배정 목록). 올해 재학 중이면서 학년이나 학급이 비어 있는 학생과, 가입 때 적은 반이 명단과 맞지 않은 학생(needsConfirm)을 준다.
// 동명 재학생은 번호 중복을 피해 배치하도록 이름 없이 함께 준다. 배치 쓰기는 PATCH /api/console/students/enrollment 가 한다.
// POST 는 확인 필요 학생을 확인한다(학생은 그 반에 그대로 있고 목록에서만 빠진다). 이미 확인된 학생은 200 changed false 로 끝난다.

import { z } from "zod";

export type PoolStudent = z.output<typeof poolStudentSchema>;
/** 브라우저가 보내는 모양. */
export type AssignPoolConfirmRequest = z.input<
  typeof assignPoolConfirmRequestSchema
>;

// 비어 있으면 값이 없는 것으로 본다.
const filterText = z
  .string()
  .transform((value) => (value === "" ? undefined : value))
  .optional();

const positiveInt = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number);

export const assignPoolQuerySchema = z.object({
  page: positiveInt.optional(),
  pageSize: positiveInt.optional(),
  grade: filterText,
  /** 동명 재학생 확인만 그 반으로 좁힌다(결정 105). 목록에 오는 학생은 줄이지 않는다. */
  classId: filterText,
  /** 이름의 부분 일치. 앞뒤 공백을 떼고 대소문자를 가리지 않는다. */
  q: z
    .string()
    .transform((value) => value.trim().toLowerCase() || undefined)
    .optional(),
});

export const assignPoolConfirmRequestSchema = z.object({
  studentId: z.string().min(1),
  expectedVersion: z.number().int(),
});

export const assignPoolConfirmResponseSchema = z.object({
  version: z.number(),
  changed: z.boolean(),
});

const sameNameStudentSchema = z.object({
  grade: z.string().nullable(),
  groupName: z.string().nullable(),
  className: z.string().nullable(),
  number: z.number().nullable(),
  usedServiceCount: z.number(),
  serviceTotal: z.number(),
});

const poolStudentSchema = z.object({
  studentId: z.string(),
  name: z.string(),
  enrollmentVersion: z.number(),
  grade: z.string().nullable(),
  sameNameCount: z.number(),
  sameNameEnrolled: z.array(sameNameStudentSchema),
  /** 스스로 적은 반이 명단과 맞지 않아 확인을 기다린다. 이때만 아래 반 정보가 채워진다. */
  needsConfirm: z.boolean(),
  /** 이 교사가 확인하고 배치할 수 있다(담임은 담당 반 학생만). */
  canConfirm: z.boolean(),
  classId: z.string().nullable(),
  groupName: z.string().nullable(),
  className: z.string().nullable(),
  number: z.number().nullable(),
});

export const assignPoolResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  pageCount: z.number(),
  items: z.array(poolStudentSchema),
});
