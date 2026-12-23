// GET /api/diagnosis/report?attemptId=...
// Authorization: Bearer <access_token>
//
// 학습진단 리포트 한 건(attempt_id). 옛 브라우저 호출(diagnosis_reports select *)을 옮긴 것이다.
// 행 범위는 RLS 정책 "diagnosis_reports select own linked admin" 과 같다: 본인, 승인된 연결의 학부모, 관리자.
// RLS 는 없는 행과 권한 없는 행을 같은 빈 결과로 줬으므로 둘 다 같은 404 다. 계약은 packages/shared/diagnosis/report.ts.

import {
  reportQuery,
  type reportResponse,
} from "@winning/shared/diagnosis/report.js";
import type { z } from "zod";
import { canReadDiagnosisReports } from "#api/_lib/diagnosis/reportAccess.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = user({
  unhandledMessage: "학습진단 리포트를 불러오지 못했습니다.",
  logLabel: "diagnosis/report",
  headers: { "Cache-Control": "no-store" },
});

export const report = userFactory
  .createApp()
  .get("/", guard, validate("query", reportQuery), async (c) => {
    const { attemptId } = c.req.valid("query");
    const supabaseAdmin = c.var.supabaseAdmin;

    const { data, error } = await supabaseAdmin
      .from("diagnosis_reports")
      .select("*")
      .eq("attempt_id", attemptId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound("리포트");

    const allowed = await canReadDiagnosisReports(
      supabaseAdmin,
      c.var.user.id,
      data.profile_id,
    );
    if (!allowed) throw notFound("리포트");

    return c.json(data satisfies z.output<typeof reportResponse>);
  })
  .all("/", methodNotAllowed("GET"));
