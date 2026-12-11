// PATCH /api/growth/plan/item 계약. program-done 은 서버 간 함수만 쓰므로 요청 스키마에 없다.

import { z } from "zod";
import { uuidText } from "#shared/growth/contract.js";
import {
  nextDeadlineSchema,
  planItemViewSchema,
  planProgressSchema,
} from "#shared/growth/plan.js";

/** 실제 달력에 있는 YYYY-MM-DD. */
const realDate = z.string().refine((value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}, "deadline 은 null 또는 실제 날짜(YYYY-MM-DD)여야 해요");

export const planItemBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("check"), itemId: uuidText, done: z.boolean() }),
  z.object({
    action: z.literal("set-deadline"),
    itemId: uuidText,
    deadline: realDate.nullable(),
  }),
]);

export const planItemChangedResponseSchema = z.object({
  changed: z.literal(true),
  item: planItemViewSchema,
  progress: planProgressSchema,
  nextDeadline: nextDeadlineSchema,
  metrics: z.unknown(),
});

export const planItemUnchangedResponseSchema = z.object({
  changed: z.literal(false),
  /** already_done, already_pending, same_deadline, duplicate_confirm. */
  reason: z.string(),
  item: planItemViewSchema,
});

export const planItemResponseSchema = z.discriminatedUnion("changed", [
  planItemChangedResponseSchema,
  planItemUnchangedResponseSchema,
]);
