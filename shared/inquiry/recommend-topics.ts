// 심화탐구 주제 추천 계약. POST /api/inquiry/recommend-topics 의 요청과 응답(명세 No.19, 22, 53, 54, 개발계획 부록 B 1번).
// 오류: INVALID_BODY 400, NO_ENTITLEMENT 403, SESSION_NOT_FOUND 404, SESSION_NOT_OPEN 409, SESSION_LOCKED 409, STEP_ORDER 409,
//       ROUND_LIMIT 409(extra.maxRounds), GENERATION_RUNNING 409, ATTEMPTS_EXHAUSTED 409, GENERATION_VALIDATION_FAILED 422,
//       MODEL_UPSTREAM_FAILED 502, GENERATION_TIMEOUT 504, GENERATION_FATAL 500. 모델 실패류의 extra 는 generationFailureExtra 다.

import { z } from "zod";
import {
  quotaViewSchema,
  sessionViewSchema,
  topicViewSchema,
} from "#shared/inquiry/contract.js";

export type RecommendBody = z.input<typeof recommendBody>;
export type RecommendResponse = z.output<typeof recommendResponse>;

export const recommendBody = z.object({
  sessionId: z.string(),
  seedTopic: z.string().nullish(),
});

export const recommendResponse = z.object({
  round: z.number(),
  topics: z.array(topicViewSchema),
  /** 이번 요청이 세션 1회를 차감했는지. 이미 차감된 세션의 재추천은 false. */
  charged: z.boolean(),
  quota: quotaViewSchema.nullable(),
  attempts: z.number(),
  gradeNote: z.string().nullable(),
  /** 라운드 수와 상태가 갱신된 세션. */
  session: sessionViewSchema,
});
