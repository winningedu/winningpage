// GET /api/cron/coupon-after-30-days, "서비스 이용 30일 이후" 자동발급 (매일 20:30 UTC, CPN-03#3.9)
//
// 날짜 판정, 소급 제외, 중복 방지는 fn_grant_after_30_days_coupons 가 한다. 거른 날은 다음 실행이 메운다.
//
// 응답: 200 { granted }, 실패는 problem(401 UNAUTHORIZED, 405, 500).

import { cronApp, cronRoute } from "#api/_lib/hono/cron.js";

export const config = { runtime: "nodejs" };

const guard = cronRoute({
  authFailureMessage: "Unauthorized",
  unhandledMessage: "30일 쿠폰 발급 중 오류가 발생했습니다.",
  logLabel: "cron/coupon-after-30-days",
});

const app = cronApp("/api/cron/coupon-after-30-days", guard, async (c) => {
  const { data, error } = await c.var.supabaseAdmin.rpc(
    "fn_grant_after_30_days_coupons",
  );
  if (error) throw new Error(`coupon-after-30-days db ${error.code}`);

  console.log(`cron/coupon-after-30-days 발급 ${data}`);

  return c.json({ granted: data });
});

export default { fetch: app.fetch };
