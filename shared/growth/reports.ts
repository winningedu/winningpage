// GET /api/growth/reports 계약. 쿼리 하나로 목록(본인, 학부모의 자녀)과 상세를 가른다.
// 큰 jsonb(narrative, consistency, axes, sections 등)는 AI 가 만든 본문이라 느슨하게 둔다.

import { z } from "zod";
import {
  reportStatusSchema,
  semesterKeySchema,
  stepProgressSchema,
  uuidText,
} from "#shared/growth/contract.js";

/** view 는 parent 가 아니면 모두 본인 보기로 본다(예전과 같다). */
export const reportsQuery = z.object({
  reportId: uuidText.optional(),
  childId: uuidText.optional(),
  view: z.string().optional(),
});

export const reportListItemSchema = z.object({
  id: z.string(),
  status: reportStatusSchema,
  track: z.string().nullable(),
  issuedAt: z.string().nullable(),
  theme: z.string().nullable(),
  lastActivityAt: z.string(),
  plan: z.object({ total: z.number(), done: z.number() }).nullable(),
});

/** 미완 회차 요약 1건. 생성 화면 재진입용. */
export const openReportSummarySchema = z.object({
  id: z.string(),
  status: reportStatusSchema,
  currentStep: z.number(),
  track: z.string().nullable(),
  progress: z.array(stepProgressSchema),
  nextStep: z.number().nullable(),
  terminal: z
    .object({ reason: z.string(), at: z.string(), step: z.number() })
    .nullable(),
  lastActivityAt: z.string(),
});

export const lastTerminalSchema = z.object({
  reportId: z.string(),
  reason: z.string(),
  at: z.string(),
  step: z.number(),
});

/** 본인 목록. 회원 시간대(IANA)로 미완 회차 날짜를 센다. */
export const reportsListResponseSchema = z.object({
  timeZone: z.string(),
  items: z.array(reportListItemSchema),
  open: openReportSummarySchema.nullable(),
  archivedCount: z.number(),
  lastTerminal: lastTerminalSchema.nullable(),
});

/** 학부모가 자녀의 완료 회차를 볼 때의 목록. child.name 은 이름이 없으면 null. */
export const childReportsListResponseSchema = reportsListResponseSchema.extend({
  child: z.object({ id: z.string(), name: z.string().nullable() }),
});

export const reportPlanItemSchema = z.looseObject({ id: z.string() });

export const reportDetailResponseSchema = z.object({
  timeZone: z.string(),
  report: z.object({
    id: z.string(),
    status: reportStatusSchema,
    track: z.string().nullable(),
    issuedAt: z.string().nullable(),
    currentStep: z.number(),
    progress: z.array(stepProgressSchema),
    range: z
      .object({
        semesters: z.array(semesterKeySchema),
        description: z.string(),
      })
      .nullable(),
    omitted: z
      .object({ ids: z.array(z.string()), reasons: z.array(z.string()) })
      .nullable(),
    narrative: z.unknown(),
    overview: z.array(z.unknown()),
    consistency: z.unknown(),
    axes: z.unknown(),
    sections: z.array(z.unknown()),
    /** view=parent 일 때 뺀 성적 민감 섹션 id. */
    excludedSectionIds: z.array(z.string()),
    planItems: z.array(reportPlanItemSchema),
    lastActivityAt: z.string(),
  }),
});

/** 409 REPORT_NOT_COMPLETED 에 실리는 확장 멤버. */
export const reportNotCompletedExtra = z.object({
  open: openReportSummarySchema.optional(),
});
