// /api/console/memos 계약. W9 교사 메모 패널이 목록을 읽고 메모를 저장한다.

import { z } from "zod";

export type MemoSaveRequest = z.input<typeof memoSaveRequestSchema>;

const MEMO_MAX_LENGTH = 2000;

export const memosQuerySchema = z.object({
  studentId: z.string().min(1),
});

/** body 는 앞뒤 공백을 뗀 값이 1자 이상 2000자 이하다. requestId 는 같은 저장을 다시 보낼 때 같은 값을 쓰는 UUID 다. */
export const memoSaveRequestSchema = z.object({
  studentId: z.string().min(1),
  body: z.string().trim().min(1).max(MEMO_MAX_LENGTH),
  requestId: z.guid(),
});

export const memoItemSchema = z.object({
  id: z.string(),
  body: z.string(),
  createdAt: z.string(),
  authorName: z.string(),
  canDelete: z.boolean(),
});

export const memosResponseSchema = z.object({
  memos: z.array(memoItemSchema),
});

export const memoSaveResponseSchema = z.object({
  memo: memoItemSchema,
});
