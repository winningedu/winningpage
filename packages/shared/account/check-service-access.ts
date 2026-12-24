// 이용권 확인 계약. POST /api/check-service-access 의 요청, 응답 스키마와 problem code.
// 이 응답은 안내용이다. 차단 권위는 회차를 차감하는 RPC 와 apps/api/performance/* 응답이다.
// 회차 4필드(quotaRemaining, quotaTotal, planEndsAt, planLabel)는 null 이면 무제한이거나 정보가 없다.
// tenantReason 과 limitKind 는 기관 기준(스쿨멘토, 이용 기간 안의 프리미엄 회원) 응답에만 있다.

import { z } from "zod";

export const CHECK_SERVICE_ACCESS_CODE = {
  UNKNOWN_SERVICE: "UNKNOWN_SERVICE",
} as const;

export const checkServiceAccessBody = z.object({
  service_key: z.string("알 수 없는 서비스입니다."),
});

export const checkServiceAccessResponse = z.looseObject({
  allowed: z.boolean(),
  quotaRemaining: z.number().nullable(),
  quotaTotal: z.number().nullable(),
  planEndsAt: z.string().nullable(),
  planLabel: z.string().nullable(),
  tenantReason: z.string().nullable().optional(),
  limitKind: z.enum(["month", "term"]).nullable().optional(),
});
