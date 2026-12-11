// GET /api/cron/consult-logs-retention, 회원 상담 기록 보관 기간 정리 (매일 20:00 UTC)
//
// 작성 3년이 지난 member_consult_logs 행을 지운다. 상담 기록에는 환불, 불만 통화가 적히기 쉬워
// 전자상거래법 시행령 제6조 제1항 제4호(소비자의 불만 또는 분쟁처리에 관한 기록 3년)를 파기 기한으로 쓴다.
// 기준은 같은 달력 날짜의 3년 전이다(일수로 빼면 윤년에 하루 일찍 지운다).
//
// 응답: 200 { cutoff, deleted }, 실패는 problem(401 UNAUTHORIZED, 405, 500).

import { cronApp, cronRoute } from "#api/_lib/hono/cron.js";

export const config = { runtime: "nodejs" };

const RETENTION_YEARS = 3;

const guard = cronRoute({
  authFailureMessage: "Unauthorized",
  unhandledMessage: "상담 기록 정리 중 오류가 발생했습니다.",
  logLabel: "cron/consult-logs-retention",
});

const app = cronApp("/api/cron/consult-logs-retention", guard, async (c) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - RETENTION_YEARS);
  const cutoff = d.toISOString();

  const { data, error } = await c.var.supabaseAdmin
    .from("member_consult_logs")
    .delete()
    .lt("created_at", cutoff)
    .select("id");
  if (error) throw error;

  const deleted = (data ?? []).length;
  console.log(
    `cron/consult-logs-retention cutoff=${cutoff} 상담 기록 ${deleted}건 삭제`,
  );

  return c.json({ cutoff, deleted });
});

export default { fetch: app.fetch };
