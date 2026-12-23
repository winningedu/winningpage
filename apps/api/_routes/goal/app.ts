// 목표관리 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/goal", goal) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. vercel.json 이 /api/goal 아래 경로를 /api/app(관리자 백필만 /api/app-60)으로 보낸다.

import { baseFactory } from "#api/_lib/hono/factory.js";
import { goalAdmin } from "#api/_routes/goal/admin/app.js";
import { advice } from "#api/_routes/goal/advice.js";
import { dailyRecord } from "#api/_routes/goal/daily-record.js";
import { grades } from "#api/_routes/goal/grades.js";
import { intake } from "#api/_routes/goal/intake.js";
import { intakeUpdate } from "#api/_routes/goal/intake-update.js";
import { planTasks } from "#api/_routes/goal/plan-tasks.js";
import { ranking } from "#api/_routes/goal/ranking.js";
import { report } from "#api/_routes/goal/report.js";
import { schedules } from "#api/_routes/goal/schedules.js";
import { student } from "#api/_routes/goal/student.js";
import { timer } from "#api/_routes/goal/timer.js";
import { workbooks } from "#api/_routes/goal/workbooks.js";

export const goal = baseFactory
  .createApp()
  .route("/admin", goalAdmin)
  .route("/advice", advice)
  .route("/daily-record", dailyRecord)
  .route("/grades", grades)
  .route("/intake", intake)
  .route("/intake-update", intakeUpdate)
  .route("/plan-tasks", planTasks)
  .route("/ranking", ranking)
  .route("/report", report)
  .route("/schedules", schedules)
  .route("/student", student)
  .route("/timer", timer)
  .route("/workbooks", workbooks);
