// 심화탐구 API 클라이언트, /api/inquiry/* 엔드포인트의 호출 함수(계약: packages/shared/inquiry 의 zod 스키마).
//
// 모든 함수는 예외를 던지지 않는다. 실패도 ApiResult(apiResult.ts)로 돌려준다.
//   { kind: "ok", data } | { kind: "error", status, code, message, extra? } | { kind: "timeout" }
// 서버에 닿지 못한 실패는 status 0(세션 없음은 401 UNAUTHENTICATED, 네트워크는 NETWORK)이다.
// 성공 응답은 계약 스키마로 읽고 어긋나면 INVALID_RESPONSE 오류다. 서버 problem 의 확장 멤버(tenantReason, attempts 등)는 extra 로 온다.
//
// 타임아웃: AI 를 부르는 생성 3개(recommendTopics, createPlanReport, evaluateReport)는
// 서버 maxDuration 60초보다 넉넉한 70초(performance/apiClient.ts)를 쓴다. 나머지는 api 클라이언트 기본 15초다.
//
// 타입은 types.ts 에 있고 이 파일이 다시 내보낸다. 화면은 이 파일 하나만 import 한다.

import { assetsResponse } from "@winning/shared/inquiry/assets.js";
import { evaluateResponse } from "@winning/shared/inquiry/evaluate-report.js";
import { finalizeResponse } from "@winning/shared/inquiry/finalize.js";
import { planReportResponse } from "@winning/shared/inquiry/plan-report.js";
import { recommendResponse } from "@winning/shared/inquiry/recommend-topics.js";
import {
  reportsDetailResponse,
  reportsListResponse,
} from "@winning/shared/inquiry/reports.js";
import { sessionResponse } from "@winning/shared/inquiry/session.js";
import { submissionResponse } from "@winning/shared/inquiry/submission.js";
import type {
  AssetsBody,
  AssetsResponse,
  EvaluateBody,
  EvaluateResponse,
  FinalizeBody,
  FinalizeResponse,
  PlanReportBody,
  PlanReportResponse,
  RecommendBody,
  RecommendResponse,
  ReportsDetailResponse,
  ReportsListResponse,
  SessionBody,
  SessionResponse,
  SubmissionBody,
  SubmissionResponse,
} from "@/lib/inquiry/types";
import { requestJson } from "@/lib/selfeval/request";

export type { ApiResult } from "@/lib/inquiry/apiResult";
export type * from "@/lib/inquiry/types";

// ── 세션, 자산, 작성본 ────────────────────────────────────────────────
/** 화면 1 부트스트랩. resume 은 열린 세션 조회, create 는 정보 입력 제출. */
export function postSession(req: SessionBody, signal?: AbortSignal) {
  return requestJson<SessionResponse>("inquiry/session", sessionResponse, {
    method: "POST",
    body: req,
    signal,
  });
}

/** 세션의 선택 자산 집합을 통째로 교체한다. */
export function postAssets(req: AssetsBody) {
  return requestJson<AssetsResponse>("inquiry/assets", assetsResponse, {
    method: "POST",
    body: req,
  });
}

/** draft 작성본 저장(60초 자동 저장과 수동 저장 공용). */
export function postSubmission(req: SubmissionBody) {
  return requestJson<SubmissionResponse>(
    "inquiry/submission",
    submissionResponse,
    { method: "POST", body: req },
  );
}

// ── 조회 ──────────────────────────────────────────────────────────────
export function fetchReports(signal?: AbortSignal) {
  return requestJson<ReportsListResponse>(
    "inquiry/reports",
    reportsListResponse,
    { method: "GET", signal },
  );
}

export function fetchSessionDetail(sessionId: string, signal?: AbortSignal) {
  return requestJson<ReportsDetailResponse>(
    "inquiry/reports",
    reportsDetailResponse,
    { method: "GET", search: { sessionId }, signal },
  );
}

// ── 생성(P4) ──────────────────────────────────────────────────────────
// 생성 3개는 ai 가 true 일 때 70초 타임아웃 경로를 탄다. 생성 실패 extra 는 GenerationFailureExtra.

/** 주제 3개 추천. 라운드 상한은 서버가 막는다(409 ROUND_LIMIT). */
export function recommendTopics(req: RecommendBody, ai = true) {
  return requestJson<RecommendResponse>(
    "inquiry/recommend-topics",
    recommendResponse,
    { method: "POST", body: req, ai },
  );
}

/** 주제 확정과 설계 리포트 생성. 같은 주제로 다시 부르면 저장분을 돌려준다(result "done"). */
export function createPlanReport(req: PlanReportBody, ai = true) {
  return requestJson<PlanReportResponse>(
    "inquiry/plan-report",
    planReportResponse,
    { method: "POST", body: req, ai },
  );
}

/** draft 작성본을 확정하고 평가 리포트를 만든다. */
export function evaluateReport(req: EvaluateBody, ai = true) {
  return requestJson<EvaluateResponse>(
    "inquiry/evaluate-report",
    evaluateResponse,
    { method: "POST", body: req, ai },
  );
}

/** 7항목 확정과 활동 기록 저장. 모델 호출이 없어 기본 타임아웃이다. */
export function finalizeSession(req: FinalizeBody) {
  return requestJson<FinalizeResponse>("inquiry/finalize", finalizeResponse, {
    method: "POST",
    body: req,
  });
}
