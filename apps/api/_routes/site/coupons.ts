// GET /api/site/coupons
//
// 가격 안내 쿠폰 문구. 계약은 packages/shared/site/coupons.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): "coupons public read"(is_active = true). 자동발급(가입, 첫 주문) 쿠폰은 조건을 채운 고객만 받으므로 뺀다. 지정 발행 쿠폰(target_type 이 있는 행)은 특정 고객 전용이라, 코드 발행 쿠폰(code_shape 가 있는 행)은 코드를 받은 사람의 것이라 공개 안내에서 뺀다.
//   옛 화면이 건 필터(id, title, valid_until 열, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import type { couponsResponse } from "@winning/shared/site/coupons.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "쿠폰 안내를 불러오지 못했습니다.",
  logLabel: "site/coupons",
});

const COLUMNS = "id, title, valid_until";

export const coupons = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("coupons")
      .select(COLUMNS)
      .eq("is_active", true)
      .eq("grant_on_signup", false)
      .eq("grant_on_first_order", false)
      .eq("grant_after_30_days", false)
      .is("target_type", null)
      .is("code_shape", null)
      // 서비스 제공 쿠폰은 결제 화면 어디에도 나오지 않는다(CPN-02#4).
      .eq("benefit_type", "discount")
      .order("min_amount", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof couponsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
