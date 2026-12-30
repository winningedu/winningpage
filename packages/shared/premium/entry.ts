// 컨설턴트의 학생 계정 진입. 서버(거절, 사용자 바꾸기)와 화면(헤더 붙이기)이 같이 쓴다.

import { z } from "zod";

/** POST /api/console/entry/start */
export const premiumEntryStartRequestSchema = z.object({
  studentId: z.uuid(),
  service: z.enum(["수행평가", "심화탐구", "자기평가"]),
});

/** 시작의 응답. 화면의 학생 이름은 여기서만 나온다. */
export const premiumEntryResponseSchema = z.object({
  sessionId: z.uuid(),
  studentName: z.string(),
  service: premiumEntryStartRequestSchema.shape.service,
  expiresAt: z.iso.datetime(),
});

/**
 * POST /api/console/entry/end. 다른 탭에서 새로 연 진입을 닫지 않게 나가는 진입의 id 를 받는다.
 */
export const premiumEntryEndRequestSchema = z.object({ sessionId: z.uuid() });

/** 종료의 응답. 그 id 가 지금 열린 진입이 아니면 닫지 않고 false 다. */
export const premiumEntryEndResponseSchema = z.object({ ended: z.boolean() });

/** GET /api/console/entry. 새로고침한 화면이 진입을 이어 갈 수 있는지 묻는다. */
export const premiumEntryCurrentResponseSchema = z.object({
  entry: premiumEntryResponseSchema.nullable(),
});

/** 진입 세션 번호를 싣는 요청 헤더. */
export const PREMIUM_ENTRY_HEADER = "X-Premium-Entry";

/**
 * 진입 중에 학생으로 처리하는 라우트. 여기 없는 요청은 서버가 거절한다. 앞부분 글자로 묶지 않고 하나씩 적는다.
 * service 는 그 서비스로 연 세션만 부를 수 있다는 뜻이다. null 은 본문의 service_key 가 정한다.
 */
export const PREMIUM_ENTRY_ROUTES = [
  {
    method: "POST",
    path: "/api/performance/analyze-guide",
    service: "수행평가",
  },
  { method: "GET", path: "/api/performance/bootstrap", service: "수행평가" },
  {
    method: "POST",
    path: "/api/performance/design-report",
    service: "수행평가",
  },
  {
    method: "POST",
    path: "/api/performance/discard-attachment",
    service: "수행평가",
  },
  { method: "POST", path: "/api/performance/evaluate", service: "수행평가" },
  { method: "POST", path: "/api/performance/finalize", service: "수행평가" },
  {
    method: "POST",
    path: "/api/performance/recommend-topics",
    service: "수행평가",
  },
  { method: "GET", path: "/api/performance/reports", service: "수행평가" },
  { method: "GET", path: "/api/performance/session", service: "수행평가" },
  { method: "POST", path: "/api/performance/session", service: "수행평가" },
  { method: "GET", path: "/api/performance/submission", service: "수행평가" },
  { method: "PUT", path: "/api/performance/submission", service: "수행평가" },
  { method: "POST", path: "/api/performance/upload-url", service: "수행평가" },
  { method: "POST", path: "/api/inquiry/assets", service: "심화탐구" },
  { method: "POST", path: "/api/inquiry/evaluate-report", service: "심화탐구" },
  { method: "POST", path: "/api/inquiry/finalize", service: "심화탐구" },
  { method: "POST", path: "/api/inquiry/plan-report", service: "심화탐구" },
  {
    method: "POST",
    path: "/api/inquiry/recommend-topics",
    service: "심화탐구",
  },
  { method: "GET", path: "/api/inquiry/reports", service: "심화탐구" },
  { method: "POST", path: "/api/inquiry/session", service: "심화탐구" },
  { method: "POST", path: "/api/inquiry/submission", service: "심화탐구" },
  { method: "POST", path: "/api/selfeval/analyze", service: "자기평가" },
  { method: "POST", path: "/api/selfeval/finalize", service: "자기평가" },
  { method: "POST", path: "/api/selfeval/manual-logs", service: "자기평가" },
  { method: "POST", path: "/api/selfeval/pick-records", service: "자기평가" },
  { method: "GET", path: "/api/selfeval/report", service: "자기평가" },
  { method: "POST", path: "/api/selfeval/report", service: "자기평가" },
  { method: "GET", path: "/api/selfeval/reports", service: "자기평가" },
  { method: "POST", path: "/api/selfeval/session", service: "자기평가" },
  { method: "POST", path: "/api/selfeval/verify", service: "자기평가" },
  { method: "POST", path: "/api/selfeval/write", service: "자기평가" },
  { method: "POST", path: "/api/check-service-access", service: null },
] as const;
