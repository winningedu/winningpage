// GET /api/growth/plan 계약. 쿼리 스키마와 응답 스키마, 항목과 진행률 조각(plan/item 도 쓴다).

import { z } from "zod";
import {
  highGradeSchema,
  planDoneSourceSchema,
  planPeriodSchema,
  planPrioritySchema,
  planProgramSchema,
  trackSchema,
  uuidText,
} from "#shared/growth/contract.js";

export const planQuery = z.object({ reportId: uuidText.optional() });

/** 응답용 항목. 마감 상태와 이월 여부를 붙인 모양이다. */
export const planItemViewSchema = z.object({
  id: z.string(),
  program: planProgramSchema,
  title: z.string(),
  description: z.string().nullable(),
  priority: planPrioritySchema,
  axis: z.string().nullable(),
  category: z.string().nullable(),
  period: planPeriodSchema,
  periodLabel: z.string().nullable(),
  deadline: z.string().nullable(),
  dday: z.number().nullable(),
  urgent: z.boolean(),
  deadlineLabel: z.string().nullable(),
  done: z.boolean(),
  doneSource: planDoneSourceSchema.nullable(),
  doneAt: z.string().nullable(),
  carried: z.boolean(),
  carriedFromReportId: z.string().nullable(),
  sortOrder: z.number(),
});

export const planGroupSchema = z.object({
  period: planPeriodSchema,
  label: z.string(),
  periodLabel: z.string().nullable(),
  items: z.array(planItemViewSchema),
});

export const planProgressSchema = z.object({
  total: z.number(),
  done: z.number(),
  remaining: z.number(),
  percent: z.number(),
});

export const nextDeadlineSchema = z
  .object({
    itemId: z.string(),
    deadline: z.string(),
    dday: z.number(),
    urgent: z.boolean(),
  })
  .nullable();

/** self, deep 항목을 하위 프로그램으로 넘기는 전달값. */
export const programHandoffSchema = z.object({
  reportId: z.string(),
  itemId: z.string(),
  program: planProgramSchema,
  theme: z.string().nullable(),
  currentGrade: highGradeSchema.nullable(),
  stage: z.string().nullable(),
  subtheme: z.string().nullable(),
  condition: z.object({
    title: z.string(),
    description: z.string().nullable(),
    axis: z.string().nullable(),
    category: z.string().nullable(),
  }),
});

export const planBodySchema = z.object({
  reportId: z.string(),
  issuedAt: z.string().nullable(),
  track: trackSchema.nullable(),
  theme: z.string().nullable(),
  stage: z.string().nullable(),
  currentGrade: highGradeSchema.nullable(),
  subtheme: z.string().nullable(),
  groups: z.array(planGroupSchema),
  progress: planProgressSchema,
  nextDeadline: nextDeadlineSchema,
  carried: z.array(planItemViewSchema),
  avoidRepeats: z.array(z.unknown()),
  /** 리포트 시점, 현재, 전부 완료 시 지표. 조회 때 계산하며 스냅샷이 깨지면 null. */
  metrics: z.unknown(),
  /** self, deep 항목의 프로그램 이동 전달값. 키는 항목 id. */
  handoffs: z.record(z.string(), programHandoffSchema),
});

export const planResponseSchema = z.object({ plan: planBodySchema });
