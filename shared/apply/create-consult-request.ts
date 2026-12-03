// 상담 신청 계약. POST /api/create-consult-request 의 요청, 응답 스키마와 실패 code.
// 오류는 problem 이고 code 는 브라우저가 비교하는 값이다. 문구는 detail 로 간다.

import { z } from "zod";

export const CONSULT_REQUEST_ERROR = {
  INVALID_NAME: "invalid_name",
  INVALID_PHONE: "invalid_phone",
  INVALID_EMAIL: "invalid_email",
  INVALID_SERVICE: "invalid_service",
  MESSAGE_TOO_LONG: "message_too_long",
  AGREEMENT_REQUIRED: "agreement_required",
  DUPLICATE_REQUEST: "duplicate_request",
  CLIENT_IP_MISSING: "client_ip_missing",
  RATE_LIMITED: "rate_limited",
  UNKNOWN: "unknown",
} as const;

// 값의 모양은 서버가 손으로 본다. 잘못된 값도 항목별 문구와 code 로 답하려고 모양을 좁히지 않는다.
export const createConsultRequestBody = z.object({
  name: z.unknown().optional(),
  phone: z.unknown().optional(),
  email: z.unknown().optional(),
  service: z.unknown().optional(),
  message: z.unknown().optional(),
  agree: z.unknown().optional(),
});

export const createConsultRequestResponseSchema = z.looseObject({});
