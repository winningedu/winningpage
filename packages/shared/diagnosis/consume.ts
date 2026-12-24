// 학습진단 제출 소진 계약. POST /api/diagnosis/consume 의 요청, 응답 스키마와 problem code.
// consume_diagnosis_attempt RPC 를 감싸는 유일한 라우트다. attemptId 는 클라이언트가 제출 직전에 만드는 uuid 로 재시도 멱등 키다.
// 거부 응답(403, 409)은 problem 이고 quotaRemaining, quotaTotal, planEndsAt, tenantReason 이 확장 멤버로 실린다.

import { z } from "zod";

export const DIAGNOSIS_CONSUME_CODE = {
  INVALID_ATTEMPT_ID: "INVALID_ATTEMPT_ID",
  NO_ENTITLEMENT: "NO_ENTITLEMENT",
  ENTITLEMENT_EXPIRED: "ENTITLEMENT_EXPIRED",
  QUOTA_EXHAUSTED: "QUOTA_EXHAUSTED",
  ATTEMPT_CONFLICT: "ATTEMPT_CONFLICT",
} as const;

export const diagnosisConsumeBody = z.object({
  attemptId: z.string().optional(),
});

export const diagnosisConsumeResponse = z.looseObject({
  status: z.enum(["free_used", "charged", "already_recorded"]),
  charged: z.boolean(),
  quotaRemaining: z.number().nullable(),
  quotaTotal: z.number().nullable(),
  planEndsAt: z.string().nullable(),
});
