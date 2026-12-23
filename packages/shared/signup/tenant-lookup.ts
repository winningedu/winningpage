// 스쿨멘토 가입 1단계 계약. POST /api/signup/tenant-lookup { code }: 소속코드로 기관을 찾는다.
// 가입 확정(school-student)도 같은 코드를 쓴다.

import { z } from "zod";

export const SIGNUP_ERROR = {
  CLIENT_IP_MISSING: "CLIENT_IP_MISSING",
  TENANT_NOT_FOUND: "TENANT_NOT_FOUND",
  /** 소속코드 오답이 IP 당 1시간 10회를 넘었다. */
  WC068: "WC068",
} as const;

export const tenantLookupBody = z.object({
  code: z
    .string({ error: "소속코드를 입력해 주세요." })
    .trim()
    .min(1, "소속코드를 입력해 주세요."),
});

export const tenantLookupResponseSchema = z.looseObject({
  tenantId: z.string(),
  name: z.string(),
  orgType: z.string(),
});
