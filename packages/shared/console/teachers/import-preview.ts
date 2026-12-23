// POST /api/console/teachers/import-preview 요청, 응답 계약. 교사 엑셀 미리보기(W15, 교 #123)가 쓴다. 행 판정 9종과 어긋난 칸은 일괄 등록(import)도 같이 쓴다.

import { z } from "zod";

export type ImportVerdict = z.output<typeof importVerdictSchema>;
export type ImportReason = z.output<typeof importReasonSchema>;
export type ImportRowInput = z.output<typeof importRowSchema>;
export type ImportPreviewRequest = z.input<typeof importPreviewRequestSchema>;

/** 전화번호와 이름으로 기존 교사를 찾는 in 목록이 URL 한도를 넘지 않게 한 번에 보는 행 수를 막는다. */
export const MAX_PREVIEW_ROWS = 200;

export const importVerdictSchema = z.enum([
  "format_error",
  "group_not_registered",
  "class_duplicate",
  "phone_conflict",
  "same_name_other",
  "shared_login",
  "same",
  "changed",
  "new",
]);

/** 형식 오류 행에서 어긋난 칸. 열 순서대로 모두 담는다. */
export const importReasonSchema = z.enum([
  "name",
  "phone",
  "grade",
  "class",
  "group_without_class",
]);

/** 행 내용의 옳고 그름은 서버 판정이 맡는다. 학년, 그룹, 반은 비워 보내도 된다. */
export const importRowSchema = z.object({
  name: z.string(),
  phone: z.string(),
  grade: z.string().default(""),
  group: z.string().default(""),
  className: z.string().default(""),
});

export const importPreviewRequestSchema = z.object({
  rows: z.array(importRowSchema).min(1).max(MAX_PREVIEW_ROWS),
});

export const importPreviewResponseSchema = z.object({
  rows: z.array(
    z.object({
      index: z.number().int(),
      verdict: importVerdictSchema,
      reasons: z.array(importReasonSchema).optional(),
    }),
  ),
});
