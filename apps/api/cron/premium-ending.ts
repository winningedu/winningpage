// GET /api/cron/premium-ending, 프리미엄 이용 종료 예고 N-03 (한 시간마다)
//
// 지정마다 현지 날짜를 보고, 두 번 보내는 것은 알림 행의 사건 키가 막는다.
//
// 응답: 200 { notified }, 실패는 problem(401 UNAUTHORIZED, 405, 500).

import { cronApp, cronRoute } from "#api/_lib/hono/cron.js";
import { notifyPremiumEnding } from "#api/_lib/premium/ending.js";
import { isTenantOnlySite } from "#api/_lib/usageBasis.js";

const guard = cronRoute({
  authFailureMessage: "Unauthorized",
  unhandledMessage: "프리미엄 종료 예고 중 오류가 발생했습니다.",
  logLabel: "cron/premium-ending",
});

const app = cronApp("/api/cron/premium-ending", guard, async (c) => {
  // 테넌트 전용 배포(스쿨멘토)의 크론은 하지 않는다. 두 배포가 같은 DB 를 본다.
  if (isTenantOnlySite()) return c.json({ notified: 0 });

  const notified = await notifyPremiumEnding(c.var.supabaseAdmin, new Date());

  console.log(`cron/premium-ending 알림 ${notified}`);

  return c.json({ notified });
});

export default { fetch: app.fetch };
