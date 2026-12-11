// 심화탐구 저장 리포트 조회 계약. GET /api/inquiry/reports 의 쿼리와 응답(명세 No.116~118, 개발계획 부록 A 4번).
// sessionId 가 없으면 목록, 있으면 상세다. 오류: INVALID_QUERY 400, NO_ENTITLEMENT 403, SESSION_NOT_FOUND 404.

import { z } from "zod";
import {
  activityFieldsSchema,
  areaSchema,
  assetViewSchema,
  designViewSchema,
  evaluationViewSchema,
  finalizePreviewSchema,
  handoffViewSchema,
  linkKindSchema,
  screenStepSchema,
  sessionViewSchema,
  submissionLabelSchema,
  submissionViewSchema,
  topicViewSchema,
} from "#shared/inquiry/contract.js";

export type ReportsListItem = z.output<typeof reportsListItemSchema>;
export type OpenItem = z.output<typeof openItemSchema>;
export type ArchivedItem = z.output<typeof archivedItemSchema>;
export type ReportsListResponse = z.output<typeof reportsListResponse>;
export type ReportsDetailResponse = z.output<typeof reportsDetailResponse>;

export const reportsQuery = z.object({ sessionId: z.string().optional() });

export const reportsListItemSchema = z.object({
  sessionId: z.string(),
  completedAt: z.string(),
  area: areaSchema,
  subject: z.string().nullable(),
  activityName: z.string().nullable(),
  topicTitle: z.string(),
  linkKind: linkKindSchema,
  score: z.number(),
  label: submissionLabelSchema,
});

export const openItemSchema = z.object({
  sessionId: z.string(),
  currentStep: screenStepSchema,
  area: areaSchema,
  subject: z.string().nullable(),
  activityName: z.string().nullable(),
  topicTitle: z.string().nullable(),
  lastActivityAt: z.string(),
});

export const archivedItemSchema = z.object({
  sessionId: z.string(),
  area: areaSchema,
  subject: z.string().nullable(),
  activityName: z.string().nullable(),
  topicTitle: z.string().nullable(),
  lastActivityAt: z.string(),
  terminal: z.object({ reason: z.string(), mode: z.string() }).nullable(),
});

export const reportsListResponse = z.object({
  /** 회원 시간대(IANA). 목록 날짜를 이 시간대로 센다. */
  timeZone: z.string(),
  items: z.array(reportsListItemSchema),
  open: openItemSchema.nullable(),
  archived: z.array(archivedItemSchema),
});

export const reportsDetailResponse = z.object({
  /** 회원 시간대(IANA). 리포트 날짜를 이 시간대로 센다. */
  timeZone: z.string(),
  session: sessionViewSchema,
  assets: z.array(assetViewSchema),
  topics: z.array(topicViewSchema),
  topic: topicViewSchema.nullable(),
  design: designViewSchema.nullable(),
  submission: submissionViewSchema.nullable(),
  evaluation: evaluationViewSchema.nullable(),
  finalizePreview: finalizePreviewSchema.nullable(),
  final: activityFieldsSchema.nullable(),
  handoff: handoffViewSchema.nullable(),
});
