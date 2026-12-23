// POST /api/console/school-year/rollover 요청과 응답 계약. 명단 적용(W11a)이다.
// 방식은 서버가 학년도로 정한다. rollover 는 졸업, 진급, 학급 배정, midyear 는 학년을 두고 그룹, 반, 번호만 바꾼다.

import { z } from "zod";
import {
  cleanName,
  MAX_CLASS_NAME_LENGTH,
  MAX_NAME_LENGTH,
  MAX_ROWS,
  ROLLOVER_GRADES,
} from "#shared/console/school-year/rollover/preview.js";

const classNumber = z.number().int().min(1).max(99);

const rolloverRowSchema = z.object({
  studentId: z.string().min(1),
  groupId: z.string().nullish(),
  className: z
    .string()
    .max(MAX_CLASS_NAME_LENGTH)
    .refine((value) => value.trim() !== ""),
  number: classNumber.nullish(),
  /** 학기 중 방식에서는 미리보기 때의 학적 version 이 있어야 한다(없으면 400). */
  version: z.number().int().min(1).optional(),
  mixed: z.boolean().nullish(),
});

const rolloverPendingSchema = z.object({
  name: z
    .string()
    .transform(cleanName)
    .pipe(z.string().min(1).max(MAX_NAME_LENGTH)),
  grade: z
    .string()
    .refine((grade) => ROLLOVER_GRADES.includes(grade))
    .nullish(),
  groupId: z.string().nullish(),
  className: z.string().max(MAX_CLASS_NAME_LENGTH).nullish(),
  number: classNumber.nullish(),
  mixed: z.boolean().nullish(),
});

export const rolloverRequestSchema = z.object({
  toYear: z.number(),
  /** 한 학생은 한 줄만(DB 도 22023 으로 막는다). */
  rows: z
    .array(rolloverRowSchema)
    .max(MAX_ROWS)
    .refine(
      (rows) => new Set(rows.map((r) => r.studentId)).size === rows.length,
      "한 학생은 한 줄만 넣을 수 있어요.",
    )
    .nullish(),
  pendingRows: z.array(rolloverPendingSchema).max(MAX_ROWS).nullish(),
});

const pendingCounts = {
  pendingStored: z.number(),
  pendingSkipped: z.number(),
  pendingDeleted: z.number(),
};

export const rolloverResponseSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("rollover"),
    graduated: z.number(),
    promoted: z.number(),
    skipped: z.number(),
    assigned: z.number(),
    ...pendingCounts,
  }),
  z.object({
    mode: z.literal("midyear"),
    updated: z.number(),
    skipped: z.number(),
    ...pendingCounts,
  }),
]);
