// 서비스 입장권 계약. POST /api/create-service-ticket 의 요청, 응답 스키마와 problem code.
// 수행평가(suhaeng)는 인앱 경로만 안내하므로 expires_at 이 없다. 외부 서비스는 SSO 티켓이 붙은 주소와 만료 시각을 받는다.

import { z } from "zod";

export const CREATE_SERVICE_TICKET_CODE = {
  UNKNOWN_SERVICE: "UNKNOWN_SERVICE",
} as const;

// service_key 가 없거나 문자열이 아니어도 옛 원본처럼 "알 수 없는 서비스" 400 으로 답하려고 unknown 으로 받는다.
export const createServiceTicketBody = z.looseObject({
  service_key: z.unknown().optional(),
});

export const createServiceTicketResponse = z.looseObject({
  service_key: z.string(),
  redirect_url: z.string(),
  expires_at: z.string().optional(),
});
