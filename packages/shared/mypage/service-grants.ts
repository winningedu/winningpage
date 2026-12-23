// 나의 서비스 계약. GET /api/mypage/service-grants 의 응답 스키마와 타입.
// 본인의 살아있는(해지되지 않은) 이용 부여 원장(grants)과 회차 소비 원장(ledger)을 함께 싣는다. 카드 한 장의 잔여 회차는 두 원장을 grant 별로 합산해 구한다.

import { z } from "zod";

export type MyServiceGrant = z.output<typeof myServiceGrant>;

export const myServiceGrant = z.object({
  id: z.string(),
  program_key: z.string(),
  granted_sessions: z.number().nullable(),
  granted_months: z.number().nullable(),
  starts_at: z.string(),
  expires_at: z.string().nullable(),
  first_accessed_at: z.string().nullable(),
});

export const myServiceGrantsResponse = z.looseObject({
  grants: z.array(myServiceGrant),
  ledger: z.array(
    z.object({
      grant_id: z.string(),
      delta: z.number(),
    }),
  ),
});
