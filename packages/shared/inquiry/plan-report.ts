// 심화탐구 설계 리포트 계약. POST /api/inquiry/plan-report 의 요청과 응답(명세 No.25, 39, 59~70, 개발계획 부록 B 2번).
// 오류: INVALID_BODY 400, NO_ENTITLEMENT 403, SESSION_NOT_FOUND 404, SESSION_NOT_OPEN 409, STEP_ORDER 409, TOPIC_NOT_IN_ROUND 409,
//       SESSION_LOCKED 409, GENERATION_RUNNING 409, ATTEMPTS_EXHAUSTED 409, GENERATION_VALIDATION_FAILED 422,
//       MODEL_UPSTREAM_FAILED 502, GENERATION_TIMEOUT 504, GENERATION_FATAL 500.

import { z } from "zod";
import {
  designViewSchema,
  sessionViewSchema,
  topicViewSchema,
} from "#shared/inquiry/contract.js";

export type PlanReportBody = z.input<typeof planReportBody>;
export type PlanReportResponse = z.output<typeof planReportResponse>;

export const planReportBody = z.object({
  sessionId: z.string(),
  topicId: z.string(),
});

export const planReportResponse = z.object({
  design: designViewSchema,
  topic: topicViewSchema,
  attempts: z.number(),
  /** done 은 이미 만들어 둔 설계를 돌려준 멱등 응답. */
  result: z.enum(["ok", "done"]),
  designReportId: z.string(),
  /** 주제 선택과 설계 id 가 반영된 세션. */
  session: sessionViewSchema,
});
