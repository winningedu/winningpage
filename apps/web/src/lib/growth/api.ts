// 성장설계 API 클라이언트, /api/growth/* 6개 엔드포인트의 호출 함수.
//
// 모든 함수는 예외를 던지지 않는다. 실패도 ApiResult(apiResult.ts)로 돌려준다.
//   { kind: "ok", data } | { kind: "error", status, code, message, extra? } | { kind: "timeout" }
// 서버에 닿지 못한 실패는 status 0(세션 없음은 401 UNAUTHENTICATED, 네트워크는 NETWORK)이다.
// 응답은 packages/shared/growth 의 계약 스키마로 읽는다(request.ts). 조회 함수는 react-query 의 signal 을 받는다.
//
// 타임아웃: AI 를 부르는 두 호출(runReportStep, collectExtract)은 서버 maxDuration 60초보다
// 넉넉한 70초, 나머지는 클라이언트 기본 15초다.
//
// 타입은 types.ts 에 있고 이 파일이 다시 내보낸다. 화면은 이 파일 하나만 import 한다.

import {
  collectCommitResponseSchema,
  collectSummaryResponseSchema,
  extractResponseSchema,
  uploadUrlResponseSchema,
} from "@winning/shared/growth/collect.js";
import { planResponseSchema } from "@winning/shared/growth/plan.js";
import { planItemResponseSchema } from "@winning/shared/growth/plan-item.js";
import { stepResponseSchema } from "@winning/shared/growth/report.js";
import {
  childReportsListResponseSchema,
  reportDetailResponseSchema,
  reportsListResponseSchema,
} from "@winning/shared/growth/reports.js";
import {
  surveyBootstrapResponseSchema,
  surveySaveResponseSchema,
} from "@winning/shared/growth/survey.js";
import { requestJson } from "@/lib/growth/request";
import type {
  ChildReportsList,
  CollectAggregateRequest,
  CollectCommitResponse,
  CollectSummaryResponse,
  ExtractResult,
  PlanItemAction,
  PlanItemChangeResponse,
  PlanResponse,
  ReportDetail,
  ReportDetailView,
  ReportStepRequest,
  ReportStepResponse,
  ReportsList,
  SaveSurveyRequest,
  SaveSurveyResponse,
  SurveyBootstrap,
  UploadRequest,
  UploadUrlResult,
} from "@/lib/growth/types";

export type { ApiResult } from "@/lib/growth/apiResult";
export type * from "@/lib/growth/types";

// ── 설문 ──────────────────────────────────────────────────────────────
export function fetchSurveyBootstrap(signal?: AbortSignal) {
  return requestJson<SurveyBootstrap>(
    "growth/survey",
    surveyBootstrapResponseSchema,
    { method: "GET", signal },
  );
}

export function saveSurvey({ reportId, answers }: SaveSurveyRequest) {
  return requestJson<SaveSurveyResponse>(
    "growth/survey",
    surveySaveResponseSchema,
    {
      method: "POST",
      body: reportId === undefined ? { answers } : { reportId, answers },
    },
  );
}

// ── 자료 수집 ─────────────────────────────────────────────────────────
export function collectSummary(body: CollectAggregateRequest) {
  return requestJson<CollectSummaryResponse>(
    "growth/collect",
    collectSummaryResponseSchema,
    { method: "POST", body: { action: "summary", ...body } },
  );
}

export function collectCommit(body: CollectAggregateRequest) {
  return requestJson<CollectCommitResponse>(
    "growth/collect",
    collectCommitResponseSchema,
    { method: "POST", body: { action: "commit", ...body } },
  );
}

export function collectUploadUrl(upload: UploadRequest) {
  return requestJson<UploadUrlResult>(
    "growth/collect",
    uploadUrlResponseSchema,
    { method: "POST", body: { action: "upload-url", ...upload } },
  );
}

/** AI 추출. 70초 타임아웃. 추출 실패(status failed)도 HTTP 200 이라 ok 로 온다. */
export function collectExtract(uploadId: string) {
  return requestJson<ExtractResult>("growth/collect", extractResponseSchema, {
    method: "POST",
    body: { action: "extract", uploadId },
    ai: true,
  });
}

// ── 리포트 생성 ───────────────────────────────────────────────────────
/** 한 번에 한 단계(1~8)를 실행한다. 70초 타임아웃. 응답의 nextStep 으로 이어서 부른다. */
export function runReportStep({ reportId, step }: ReportStepRequest) {
  return requestJson<ReportStepResponse>("growth/report", stepResponseSchema, {
    method: "POST",
    body: { reportId, step },
    ai: true,
  });
}

// ── 저장 리포트 ───────────────────────────────────────────────────────
export function fetchReports(signal?: AbortSignal) {
  return requestJson<ReportsList>("growth/reports", reportsListResponseSchema, {
    method: "GET",
    signal,
  });
}

export function fetchReportDetail(
  reportId: string,
  view?: ReportDetailView,
  signal?: AbortSignal,
) {
  return requestJson<ReportDetail>(
    "growth/reports",
    reportDetailResponseSchema,
    { method: "GET", search: { reportId, ...(view ? { view } : {}) }, signal },
  );
}

// ── 학부모 열람 ───────────────────────────────────────────────────────
/** 학부모가 자녀의 완료 회차 목록을 본다. 연결된 자녀가 아니면 403 NOT_LINKED. */
export function fetchChildReports(childId: string, signal?: AbortSignal) {
  return requestJson<ChildReportsList>(
    "growth/reports",
    childReportsListResponseSchema,
    { method: "GET", search: { childId }, signal },
  );
}

/** 학부모가 자녀의 완료 회차 한 건을 본다. 성적 민감 섹션은 서버가 뺀다. */
export function fetchChildReportDetail(
  childId: string,
  reportId: string,
  signal?: AbortSignal,
) {
  return requestJson<ReportDetail>(
    "growth/reports",
    reportDetailResponseSchema,
    { method: "GET", search: { reportId, childId, view: "parent" }, signal },
  );
}

// ── 실행계획 ──────────────────────────────────────────────────────────
/** reportId 를 생략하면 서버가 가장 최근 완료 회차를 쓴다. */
export function fetchPlan(reportId?: string, signal?: AbortSignal) {
  return requestJson<PlanResponse>("growth/plan", planResponseSchema, {
    method: "GET",
    ...(reportId ? { search: { reportId } } : {}),
    signal,
  });
}

export function patchPlanItem(action: PlanItemAction) {
  return requestJson<PlanItemChangeResponse>(
    "growth/plan/item",
    planItemResponseSchema,
    { method: "PATCH", body: action },
  );
}
