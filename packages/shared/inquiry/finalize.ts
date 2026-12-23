// 심화탐구 확정과 저장 계약. POST /api/inquiry/finalize 의 요청과 응답(명세 No.103~106, 25, 111, 179, 180, 개발계획 부록 B 4번).
// 오류: INVALID_BODY 400(extra.missing), NO_ENTITLEMENT 403, SESSION_NOT_FOUND 404, STEP_ORDER 409, SESSION_NOT_OPEN 409.

import { z } from "zod";
import { activityFieldsSchema } from "#shared/inquiry/contract.js";

export type FinalizeBody = z.input<typeof finalizeBody>;
export type FinalizeResponse = z.output<typeof finalizeResponse>;

export const finalizeBody = z.object({
  sessionId: z.string(),
  fields: activityFieldsSchema,
});

export const finalizeResponse = z.object({
  status: z.enum(["completed", "already_completed"]),
  activityRecordId: z.string().nullable(),
  finalReportId: z.string().nullable(),
  /** 성장설계 회신 결과. 과제가 없으면 null. */
  replySent: z.boolean().nullable(),
});
