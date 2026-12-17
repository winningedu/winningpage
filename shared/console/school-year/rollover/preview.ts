// POST /api/console/school-year/rollover/preview 요청과 응답 계약. 학년도 넘기기(W11 ③)의 미리보기다.
// 붙여넣은 명단 줄을 현재 재학생과 맞춰 줄마다 결과를 돌려준다. applyRows 와 pendingRows 는 화면이 그대로 POST /rollover 에 넘긴다.
// 명단 적용(rollover)이 같은 한도와 학년 목록을 써서 여기에 둔다.

import { z } from "zod";
import { SCHOOL_GRADES } from "#shared/common/grades.js";

export type PreviewResult = z.output<typeof previewResultSchema>;
export type FormatReason = z.output<typeof formatReasonSchema>;
export type PreviewSlot = z.output<typeof previewSlotSchema>;
export type PreviewRow = z.output<typeof previewRowSchema>;
export type ApplyRow = z.output<typeof applyRowSchema>;
export type PendingRow = z.output<typeof pendingRowSchema>;
export type PreviewResponse = z.output<typeof previewResponseSchema>;

/** 한 번에 읽는 명단 줄 수의 한도(미리보기와 적용이 같이 쓴다). */
export const MAX_ROWS = 3000;
/** 가입 전 줄의 이름과 반 이름 길이 한도(적용이 같은 한도로 막는다). */
export const MAX_NAME_LENGTH = 50;
export const MAX_CLASS_NAME_LENGTH = 30;

const GRADES = SCHOOL_GRADES;
export const ROLLOVER_GRADES: readonly string[] = GRADES;

/** 제어 문자와 서식 문자(보이지 않는 글자)를 뺀 이름. */
export const cleanName = (name: string) =>
  name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim();

export const previewRequestSchema = z.object({
  /** 서버가 정한 기관의 다음 학년도(넘기기) 또는 현재 학년도(학기 중). */
  toYear: z.number().int(),
  /** 붙여넣은 명단. */
  text: z.string(),
});

const previewResultSchema = z.enum([
  "applied",
  "student_not_found",
  "graduating",
  "check_target",
  "duplicate_target",
  "same_name",
  "no_homeroom",
  "class_changed",
  "format_error",
]);

/** 형식 오류가 난 칸. */
const formatReasonSchema = z.enum(["grade", "class", "group"]);

const previewSlotSchema = z.object({
  /** 다학년 학급이면 null. */
  grade: z.string().nullable(),
  groupName: z.string().nullable(),
  className: z.string().nullable(),
  number: z.number().nullable(),
  /** 다학년 학급이면 true(아니면 키가 없다). */
  mixed: z.boolean().optional(),
});

const previewRowSchema = z.object({
  line: z.number(),
  displayName: z.string(),
  from: previewSlotSchema.nullable(),
  to: previewSlotSchema.nullable(),
  studentId: z.string().nullable(),
  result: previewResultSchema,
  /** 반이 바뀌는 줄(class_changed)에서 새 반에 담임이 없을 때. */
  noHomeroom: z.boolean().optional(),
  /** 형식 오류(format_error) 줄에서 틀린 칸. */
  reasons: z.array(formatReasonSchema).optional(),
  /** 형식 오류 줄에서 틀린 칸마다 사람이 적은 글 그대로. */
  values: z.partialRecord(formatReasonSchema, z.string()).optional(),
});

const applyRowSchema = z.object({
  studentId: z.string(),
  groupId: z.string().nullable(),
  className: z.string(),
  number: z.number().nullable(),
  /** 학기 중 방식에서만. 미리보기 때의 학적 version. */
  version: z.number().optional(),
  /** 다학년 학급 줄이면 true(아니면 키가 없다). */
  mixed: z.boolean().optional(),
});

/** 가입하지 않은 학생의 명단 줄. 다학년 줄의 학년만 null 일 수 있다. */
const pendingRowSchema = z.object({
  name: z.string(),
  grade: z.string().nullable(),
  groupId: z.string().nullable(),
  className: z.string().nullable(),
  number: z.number().nullable(),
  /** 다학년 학급 줄이면 true(아니면 키가 없다). */
  mixed: z.boolean().optional(),
});

export const previewResponseSchema = z.object({
  rows: z.array(previewRowSchema),
  applyRows: z.array(applyRowSchema),
  pendingRows: z.array(pendingRowSchema),
  summary: z.object({
    graduate: z.number(),
    promote: z.number(),
    waiting: z.number(),
  }),
});
