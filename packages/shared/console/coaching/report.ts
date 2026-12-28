// GET /api/console/coaching/report 계약. W9b 리포트 보기 전용(인쇄와 내려받기 없음).
// 서비스마다 학생 화면의 리포트 컴포넌트가 읽는 리포트를 그대로 돌려준다. 그 컴포넌트가 그리지 않는 칸은 싣지 않는다.

import { z } from "zod";
import { serviceKeySchema } from "#shared/console/coaching.js";
import { reportResponse as diagnosisReportResponse } from "#shared/diagnosis/report.js";
import { reportPayload as goalReportPayload } from "#shared/goal/report.js";
import { uuidText } from "#shared/growth/contract.js";
import { reportDetailResponseSchema } from "#shared/growth/reports.js";
import {
  designViewSchema,
  evaluationViewSchema,
} from "#shared/inquiry/contract.js";
import { reportPayloadSchema } from "#shared/selfeval/report.js";

export type ReportView = z.output<typeof coachingReportResponseSchema>;

/** 수행평가와 심화탐구 리포트의 두 쪽. */
export type ReportHalf = "design" | "result";

export const coachingReportQuerySchema = z.object({
  studentId: z.string().min(1),
  service: serviceKeySchema,
  /** 목록 줄 하나의 id(수행평가, 심화탐구, 자기평가는 세션, 성장설계는 회차). 없으면 가장 최근 리포트다. */
  itemId: uuidText.optional(),
  /** 목표관리 월별 리포트의 달(YYYY-MM). 없으면 학생 시간대의 이번 달이다. */
  period: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
});

/** 목표관리: 학생 월별 성장 리포트(GET /api/goal/report?type=monthly 와 같은 본문). 선택 가능한 달 목록(periodOptions)과 지금 달(activePeriod)이 본문에 들어 있다. */
const goalReportSchema = z.object({
  service: z.literal("goal"),
  title: z.string(),
  report: goalReportPayload,
});

/** 학습진단: 저장 행. payload 는 서버가 v3 문서 스키마로 확인한 뒤 싣는다. snapshot 은 옛 리포트의 학년만 담는다. */
const diagnosisReportSchema = z.object({
  service: z.literal("diagnosis"),
  title: z.string(),
  report: diagnosisReportResponse
    .pick({ schema_version: true, diagnosed_at: true, payload: true })
    .extend({ snapshot: z.unknown() }),
});

/** 수행평가 리포트 섹션. 학생 화면(SectionedReportView)이 읽는 칸만 둔다. */
const performanceSectionSchema = z.object({
  id: z.string().exactOptional(),
  label: z.string(),
  text: z.string().exactOptional(),
  blocks: z.array(z.record(z.string(), z.unknown())).exactOptional(),
});

/** 수행평가: 같은 세션의 설계 리포트와 평가 리포트. 없는 쪽은 null 이다. */
export const performanceReportSchema = z.object({
  service: z.literal("performance"),
  title: z.string(),
  design: z.object({ sections: z.array(performanceSectionSchema) }).nullable(),
  evaluation: z
    .object({
      score: z.number().nullable(),
      summary: z.string(),
      sections: z.array(performanceSectionSchema),
    })
    .nullable(),
});

/** 성장설계: 학생 리포트 본문(ReportBody)이 그리는 칸. 교사는 학생 본인 보기와 같은 전체 섹션을 본다. */
export const growthReportSchema = z.object({
  service: z.literal("growth"),
  title: z.string(),
  report: reportDetailResponseSchema.shape.report.pick({
    narrative: true,
    overview: true,
    sections: true,
    omitted: true,
    excludedSectionIds: true,
  }),
});

/** 심화탐구: 학생 보관함 상세와 같은 설계 리포트와 평가 리포트. 없는 쪽은 null 이다. */
export const inquiryReportSchema = z.object({
  service: z.literal("inquiry"),
  title: z.string(),
  design: designViewSchema.nullable(),
  evaluation: evaluationViewSchema.nullable(),
});

/** 자기평가: 학생 리포트 화면이 그리는 문서(표지와 01~05장). */
export const selfevalReportSchema = z.object({
  service: z.literal("selfeval"),
  title: z.string(),
  report: reportPayloadSchema,
});

export const coachingReportResponseSchema = z.discriminatedUnion("service", [
  diagnosisReportSchema,
  goalReportSchema,
  growthReportSchema,
  inquiryReportSchema,
  performanceReportSchema,
  selfevalReportSchema,
]);
