// GET /api/mypage/service-coupons (X-Time-Zone 필수)   POST /api/mypage/service-coupons/claim
// Authorization: Bearer <access_token>
//
// 위닝 마이페이지 쿠폰 칸(CPN-02#4). 계약은 packages/shared/mypage/service-coupons.ts 다. 두 DB 함수는 service_role 에만 열려 있어
// 받는 계정(p_user_id)은 본문이 아니라 검증한 토큰에서 넣는다. 학생이 본인이거나 승인된 자녀인지는 함수가 본다.
// 멱등은 자원 키(학생과 쿠폰, 무작위 코드의 UNIQUE 인덱스)라 Idempotency-Key 를 받지 않는다. 받은 기록(coupon_redemptions)이 감사 기록이다.
//
//   200 { items } | { status }   400 VALIDATION_FAILED, TIME_ZONE_REQUIRED   401 UNAUTHENTICATED
//   403, 404, 409 SERVICE_COUPON_*   500

import {
  claimServiceCouponBody,
  claimServiceCouponResponse,
  myServiceCouponsResponse,
} from "@winning/shared/mypage/service-coupons.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";

const guard = user({
  unhandledMessage: "쿠폰을 처리하지 못했어요.",
  logLabel: "mypage/service-coupons",
  headers: { "Cache-Control": "no-store" },
});

// 함수가 돌려주는 거절 status 와 응답. code 는 SERVICE_COUPON_<STATUS> 다.
const REFUSALS: Record<string, [status: number, detail: string]> = {
  sold_out: [409, "발급 수량이 모두 소진되었습니다."],
  not_linked: [403, "연결된 자녀가 있어야 받을 수 있어요"],
  no_time_zone: [409, "학생 정보에 시간대가 없어 받을 수 없어요"],
  not_found: [404, "유효하지 않은 쿠폰 코드예요."],
  not_available: [409, "지금은 받을 수 없는 쿠폰이에요."],
  not_eligible: [409, "받을 수 있는 대상이 아니에요."],
  code_used: [409, "이미 사용한 쿠폰 코드예요."],
};

export const serviceCoupons = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const timeZone = c.var.timeZone;
    if (!timeZone) throw new TimeZoneRequiredError();
    const { data, error } = await c.var.supabaseAdmin.rpc(
      "fn_service_coupon_list",
      { p_user_id: c.var.user.id, p_time_zone: timeZone },
    );
    if (error) throw error;
    return c.json(
      myServiceCouponsResponse.parse({
        items: data ?? [],
      }) satisfies z.output<typeof myServiceCouponsResponse>,
    );
  })
  .all("/", methodNotAllowed("GET"))
  .post(
    "/claim",
    guard,
    validate("json", claimServiceCouponBody),
    async (c) => {
      const body = c.req.valid("json");
      const { data, error } = await c.var.supabaseAdmin.rpc(
        "fn_claim_service_coupon",
        {
          p_user_id: c.var.user.id,
          p_student_id: body.student_id,
          ...(body.coupon_id !== undefined
            ? { p_coupon_id: body.coupon_id }
            : {}),
          ...(body.code !== undefined ? { p_code: body.code } : {}),
        },
      );
      if (error) throw error;
      const status = String((data as { status?: unknown } | null)?.status);
      const refusal = REFUSALS[status];
      if (refusal) {
        throw new ProblemError(
          refusal[0],
          refusal[1],
          `SERVICE_COUPON_${status.toUpperCase()}`,
        );
      }
      return c.json(claimServiceCouponResponse.parse({ status }));
    },
  )
  .all("/claim", methodNotAllowed("POST"));
