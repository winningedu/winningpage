// 심화탐구 평가 리포트 계약. POST /api/inquiry/evaluate-report 의 요청과 응답(명세 No.22, 71, 77, 78, 81~102, 개발계획 부록 B 3번).
// 오류: INVALID_BODY 400, NO_ENTITLEMENT 403, SESSION_NOT_FOUND 404, STEP_ORDER 409, SESSION_NOT_OPEN 409, NO_SUBMISSION 409,
//       REEVALUATION_LIMIT 409, GENERATION_RUNNING 409, ATTEMPTS_EXHAUSTED 409, SECTION_EMPTY 422, SUBMISSION_TOO_SHORT 422,
//       GENERATION_VALIDATION_FAILED 422, MODEL_UPSTREAM_FAILED 502, GENERATION_TIMEOUT 504, GENERATION_FATAL 500.

import { z } from "zod";
import {
  evaluationViewSchema,
  sessionViewSchema,
  submissionViewSchema,
} from "#shared/inquiry/contract.js";

export type EvaluateBody = z.input<typeof evaluateBody>;
export type EvaluateResponse = z.output<typeof evaluateResponse>;

export const evaluateBody = z.object({ sessionId: z.string() });

export const evaluateResponse = z.object({
  evaluation: evaluationViewSchema,
  submission: submissionViewSchema,
  session: sessionViewSchema,
  attempts: z.number(),
});
