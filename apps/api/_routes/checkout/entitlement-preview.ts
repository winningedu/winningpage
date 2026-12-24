// GET /api/checkout/entitlement-preview?orderId=&productIds=
// Authorization: Bearer <access_token>, X-Time-Zone
//
// 결제 전에 보이는 이용기간의 끝(PRD-04#5.6, 10.6). 계약은 packages/shared/checkout/entitlement-preview.ts 다.
// 날짜는 부여와 같은 DB 함수가 내고 여기서는 계산하지 않는다. 시간대는 결제 승인이 구매자 시간대로 저장할 브라우저 값이다.
//
//   200 { items }   400 VALIDATION_FAILED, TIME_ZONE_REQUIRED   401 UNAUTHENTICATED   404 ORDER_NOT_FOUND   500

import { CHECKOUT_CODE } from "@winning/shared/checkout/codes.js";
import {
  entitlementPreviewQuery,
  type entitlementPreviewResponse,
} from "@winning/shared/checkout/entitlement-preview.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";

interface PreviewPeriod {
  program_name: string;
  expires_at: string;
}

const guard = user({
  unhandledMessage: "이용 기간을 불러오지 못했습니다.",
  logLabel: "checkout/entitlement-preview",
  headers: { "Cache-Control": "no-store" },
});

export const entitlementPreview = userFactory
  .createApp()
  .get("/", guard, validate("query", entitlementPreviewQuery), async (c) => {
    const { orderId, productIds } = c.req.valid("query");
    const timeZone = c.var.timeZone;
    if (!timeZone) throw new TimeZoneRequiredError();

    // 읽기 권한은 호출자 토큰의 RLS 가 정한다. 부여 함수는 서버만 부를 수 있어 그 뒤에 관리자 클라이언트로 부른다.
    const { data: order, error } = await createSupabaseUserClient(c.var.token)
      .from("orders")
      .select("id")
      .eq("id", orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) {
      throw new ProblemError(
        404,
        "결제 요청을 찾을 수 없습니다.",
        CHECKOUT_CODE.ORDER_NOT_FOUND,
      );
    }

    const preview = await c.var.supabaseAdmin.rpc("fn_entitlement_preview", {
      p_order_id: orderId,
      p_tz: timeZone,
      ...(productIds && { p_product_ids: productIds }),
    });
    if (preview.error) throw preview.error;

    return c.json({
      items: preview.data.map((period: PreviewPeriod) => ({
        name: period.program_name,
        expiresAt: period.expires_at,
      })),
    } satisfies z.output<typeof entitlementPreviewResponse>);
  })
  .all("/", methodNotAllowed("GET"));
