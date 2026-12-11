// POST /api/console/teachers/import 요청, 응답 계약. 교사 엑셀 일괄 등록(W15)이 쓴다. 클라이언트가 20행씩 나눠 보낸다.

import { z } from "zod";
import {
  importRowSchema,
  importVerdictSchema,
} from "#shared/console/teachers/import-preview.js";

export type ImportMode = z.output<typeof importRequestSchema>["mode"];
export type ImportRequest = z.input<typeof importRequestSchema>;
export type ImportOutcome = z.output<typeof importResponseSchema>;

/** 클라이언트가 나눠 보내는 한 번의 행 수 상한(설계 R7). */
export const MAX_IMPORT_ROWS = 20;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 멱등 키는 (requestId, chunkIndex) 다. chunkIndex 는 한 가져오기를 나눈 청크의 순번(1부터)이다. */
export const importRequestSchema = z.object({
  requestId: z.string().regex(UUID_RE),
  chunkIndex: z.number().int().min(1),
  mode: z.enum(["overwrite", "skip"]),
  rows: z.array(importRowSchema).min(1).max(MAX_IMPORT_ROWS),
});

const importRowResultSchema = z.object({
  index: z.number().int(),
  verdict: importVerdictSchema,
  applied: z.boolean(),
});

/** 임시 비밀번호는 응답에만 한 번 실린다. 다시 보낸 청크(replayed)는 accounts 가 비어 있다. */
export const importResponseSchema = z.object({
  runId: z.string(),
  replayed: z.boolean(),
  counts: z.object({
    total: z.number().int(),
    created: z.number().int(),
    updated: z.number().int(),
    accounts: z.number().int(),
    errors: z.number().int(),
    skipped: z.number().int(),
  }),
  rows: z.array(importRowResultSchema),
  accounts: z.array(
    z.object({
      loginId: z.string(),
      tempPassword: z.string(),
      rowIndexes: z.array(z.number().int()),
      /** 계정 안내 알림톡 결과(W15 발송 결과, 사 #126). */
      sendStatus: z.enum(["sent", "failed", "skipped"]),
    }),
  ),
});
