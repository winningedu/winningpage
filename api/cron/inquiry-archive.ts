// GET /api/cron/inquiry-archive, 미완 심화탐구 세션 보관 처리 (매일 19:20 UTC)
//
// 마지막 활동 후 SESSION_EXPIRY_DAYS(90일)가 지난 draft / in_progress 세션을 archived 로 바꾼다
// (명세 No.26, 개발계획 부록 B 5번). 완료된 세션은 건드리지 않는다.
// 만료 세션의 차감은 되돌리지 않는다. 되돌림은 생성 실패 종결에만 쓴다.
//
// 시각: 19:20 UTC (vercel.json crons "20 19 * * *").
// 응답: 200 { archived, ids }, 실패는 problem(401 UNAUTHORIZED, 500).

import { cronApp, cronRoute } from "#api/_lib/hono/cron.js";
import { archiveExpiredSessions } from "#api/_lib/inquiry/evaluateDb.js";
import { expiryCutoffIso } from "#api/_lib/inquiry/session.js";

export const config = { runtime: "nodejs" };

const guard = cronRoute({
  authFailureMessage: "Unauthorized",
  unhandledMessage: "심화탐구 미완 세션 보관 처리 중 오류가 발생했습니다.",
  logLabel: "cron/inquiry-archive",
});

const app = cronApp("/api/cron/inquiry-archive", guard, async (c) => {
  const cutoff = expiryCutoffIso(new Date().toISOString());
  const ids = await archiveExpiredSessions(c.var.supabaseAdmin, cutoff);
  console.log(`cron/inquiry-archive cutoff=${cutoff} 보관 ${ids.length}건`);
  return c.json({ archived: ids.length, ids });
});

export default { fetch: app.fetch };
