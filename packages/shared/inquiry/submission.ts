// 심화탐구 작성본 저장 계약. POST /api/inquiry/submission 의 요청과 응답(명세 No.71, 72, 77, 78, 129, 개발계획 부록 A 3번).
// 오류: INVALID_BODY 400, NO_ENTITLEMENT 403, SESSION_NOT_FOUND 404, SESSION_NOT_OPEN 409, STEP_ORDER 409.

import { z } from "zod";
import {
  submissionSectionsSchema,
  submissionViewSchema,
} from "#shared/inquiry/contract.js";

export type SubmissionBody = z.input<typeof submissionBody>;
export type SubmissionResponse = z.output<typeof submissionResponse>;

export const submissionBody = z.object({
  sessionId: z.string(),
  sections: submissionSectionsSchema,
});

export const submissionResponse = z.object({
  submission: submissionViewSchema,
});
