// GET /api/cron/b2b-retention-purge, 기관(B2B) 보관 기간 정리 (매일 04:40 KST)
//
// 졸업한 지 2년이 지난 학생의 학적과 변경 이력, 1년이 지난 학생의 교사 메모(기관별 마지막 졸업일 기준), 학적과 같이 지우는 특이학생 지정과 상담 상태, 2년이 지난 접근 로그(권한 변경 내역은 3년)와 로그인 기록, 1년이 지난 member_purge 로그를 지우고
// (설계 5.3 fn_purge_b2b_retention, 교 #138, 사 #163, #177). 판단은 DB 함수가 하고 이 라우트는 부르기만 한다.
// 계약 종료 회원 삭제(익명화)는 여기서 하지 않는다. 본사 관리자가 수동으로 실행한다
// (POST /api/admin/tenants/member-purge, 사 #162, #176).
//
// 시각: 04:40 KST = 19:40 UTC (vercel.json crons "40 19 * * *").
// 응답: 200 지운 건수(enrollmentChangesDeleted 등), 실패는 problem(401 UNAUTHORIZED, 500).

import { cronApp, cronRoute } from "#api/_lib/hono/cron.js";

export const config = { runtime: "nodejs" };

const guard = cronRoute({
  authFailureMessage: "Unauthorized",
  unhandledMessage: "기관 보관 기간 정리 중 오류가 발생했습니다.",
  logLabel: "cron/b2b-retention-purge",
});

const app = cronApp("/api/cron/b2b-retention-purge", guard, async (c) => {
  const { data, error } = await c.var.supabaseAdmin.rpc(
    "fn_purge_b2b_retention",
  );
  if (error) throw error;

  const purged = data?.[0];
  if (!purged) throw new Error("fn_purge_b2b_retention returned no row");

  const result = {
    enrollmentChangesDeleted: Number(purged.enrollment_changes_deleted),
    enrollmentsDeleted: Number(purged.enrollments_deleted),
    accessLogsDeleted: Number(purged.access_logs_deleted),
    memosDeleted: Number(purged.memos_deleted),
    studentFlagsDeleted: Number(purged.student_flags_deleted),
    counselStatusesDeleted: Number(purged.counsel_statuses_deleted),
    loginDaysDeleted: Number(purged.login_days_deleted),
  };
  console.log(
    `cron/b2b-retention-purge 학적 이력 ${result.enrollmentChangesDeleted}건, 학적 ${result.enrollmentsDeleted}건, 접근 로그 ${result.accessLogsDeleted}건, 교사 메모 ${result.memosDeleted}건, 특이학생 ${result.studentFlagsDeleted}건, 상담 상태 ${result.counselStatusesDeleted}건, 로그인 기록 ${result.loginDaysDeleted}건 삭제`,
  );

  return c.json(result);
});

export default { fetch: app.fetch };
