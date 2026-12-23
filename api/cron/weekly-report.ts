// GET /api/cron/weekly-report — 주간 학습 리포트 발행 안내 (학생 현지 월요일 08:00)
//
// 시각: 매시 정각에 돌고(vercel.json crons "0 * * * *"), 현지 시각이 월요일
//   08시인 학생(profiles.time_zone)에게만 보낸다. 서울 학생은 일 23:00 UTC
//   실행이다. 같은 시간 안의 재실행은 dedupeKey(weeklyReport:학부모:학생:
//   주 월요일)가 같아 발송기(sendAndLog)가 한 번만 보낸다.
//
// 대상: **지난 주**에 기록이 하나라도 있는 학생의 연결된 학부모.
//   기록이 전혀 없는 학생에게 "리포트가 발행되었습니다"를 보내면 열어봤을 때
//   빈 리포트라 안 보내느니만 못하다(일간의 "기록 남긴 날만"과 같은 원칙).
//
// 링크의 reportId
//   리포트는 저장되지 않고 기간 키로 계산된다 — 주간 키는 **그 주 월요일 YMD**다
//   (api/goal/report). 그래서 지난 주 월요일을 그대로 넣는다. 이렇게 해야 2주
//   뒤에 링크를 눌러도 그 주 리포트가 열린다.
//
// 조회(지난 주 기록이 있는 학생·수신자)와 발송(sendAndLog)은
// api/_lib/goal/reportSend.ts 의 loadWeeklyReportInputs/sendWeeklyReport 로
// 옮겼다 — 관리자 재발송(api/_routes/goal/admin/resend-report.ts)이 같은 함수를
// 재사용한다. 조회는 학생 수와 무관하게 고정 횟수(배치)로 돈다.

import { mapBounded } from "@winning/core/concurrency/mapBounded.js";
import { addDaysYmd } from "@winning/core/time/day.js";
import { findDueStudents } from "#api/_lib/goal/reportNotify.js";
import {
  loadWeeklyReportInputs,
  sendWeeklyReport,
  type WeeklyReportInput,
} from "#api/_lib/goal/reportSend.js";
import { cronApp, cronRoute } from "#api/_lib/hono/cron.js";

export const config = { runtime: "nodejs", maxDuration: 300 };

// 기간(주)별 조회를 함께 시작하는 한도. 결과는 원래 순서로 쓴다.
const LOAD_CONCURRENCY = 4;

const guard = cronRoute({
  // dev 원본은 { detail: "Unauthorized" }였다. 다른 cron 라우트와 문구가 달라 여기서만 override한다.
  authFailureMessage: "Unauthorized",
  unhandledMessage: "주간 학습 리포트 발송 중 오류가 발생했습니다.",
  logLabel: "cron/weekly-report",
});

const app = cronApp("/api/cron/weekly-report", guard, async (c) => {
  const supabaseAdmin = c.var.supabaseAdmin;

  // 손으로 메울 때를 위해 주 시작일(월요일 YMD)을 강제할 수 있게 둔다.
  // 강제하면 시각, 시간대와 무관하게 그 주에 기록이 있는 학생 전원이 대상이다.
  const weekQuery = c.req.queries("week");
  const forcedWeek =
    weekQuery?.length === 1 && weekQuery[0] ? weekQuery[0] : null;

  const inputs: WeeklyReportInput[] = [];
  const weekStarts: string[] = [];
  if (forcedWeek) {
    weekStarts.push(forcedWeek);
    inputs.push(
      ...(
        await loadWeeklyReportInputs(supabaseAdmin, null, forcedWeek)
      ).values(),
    );
  } else {
    // 지금이 현지 월요일 08시인 학생을 "지난 주 월요일"별로 묶는다.
    // 주별 조회는 함께 시작하고, 결과는 주 순서대로 합친다.
    const due = [
      ...(await findDueStudents(supabaseAdmin, "weekly", new Date())),
    ];
    const loaded = await mapBounded(due, LOAD_CONCURRENCY, ([weekStart, ids]) =>
      loadWeeklyReportInputs(supabaseAdmin, ids, weekStart, {
        requireRecords: true,
      }),
    );
    due.forEach(([weekStart], index) => {
      weekStarts.push(weekStart);
      inputs.push(...(loaded[index]?.values() ?? []));
    });
  }

  if (inputs.length === 0) {
    return c.json({ weekStarts, students: 0 });
  }

  const summary = { sent: 0, failed: 0, skipped: 0 };

  for (const input of inputs) {
    const studentId = input.studentProfileId;
    const result = await sendWeeklyReport(supabaseAdmin, input);

    for (const outcome of result.outcomes) {
      if (outcome.status === "sent") summary.sent += 1;
      else if (outcome.status === "failed") {
        summary.failed += 1;
        console.error(
          `cron/weekly-report 발송 실패 student=${studentId}: ${outcome.reason}`,
        );
      } else summary.skipped += 1;
    }
  }

  console.log(
    `cron/weekly-report ${weekStarts.join(",")} — 학생 ${inputs.length}명, ${JSON.stringify(summary)}`,
  );

  return c.json({
    weekStarts,
    weekEnds: weekStarts.map((weekStart) => addDaysYmd(weekStart, 6)),
    students: inputs.length,
    ...summary,
  });
});

export default { fetch: app.fetch };
