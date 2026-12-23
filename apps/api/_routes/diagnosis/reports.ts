// GET /api/diagnosis/reports?profileId=...
// Authorization: Bearer <access_token>
//
// 한 프로필의 학습진단 리포트 목록(최신순, payload 제외). 옛 브라우저 호출(diagnosis_reports select)을 옮긴 것이다.
// 행 범위는 RLS 정책 "diagnosis_reports select own linked admin" 과 같다: 본인, 승인된 연결의 학부모, 관리자.
// 권한이 없으면 RLS 가 빈 결과를 주던 것처럼 오류 없이 빈 목록이다. 계약은 packages/shared/diagnosis/reports.ts.

import {
  reportsQuery,
  type reportsResponse,
} from "@winning/shared/diagnosis/reports.js";
import type { z } from "zod";
import { canReadDiagnosisReports } from "#api/_lib/diagnosis/reportAccess.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = user({
  unhandledMessage: "학습진단 리포트 목록을 불러오지 못했습니다.",
  logLabel: "diagnosis/reports",
  headers: { "Cache-Control": "no-store" },
});

export const reports = userFactory
  .createApp()
  .get("/", guard, validate("query", reportsQuery), async (c) => {
    const { profileId } = c.req.valid("query");
    const supabaseAdmin = c.var.supabaseAdmin;

    const allowed = await canReadDiagnosisReports(
      supabaseAdmin,
      c.var.user.id,
      profileId,
    );
    if (!allowed) {
      return c.json({ items: [] } satisfies z.output<typeof reportsResponse>);
    }

    const { data, error } = await supabaseAdmin
      .from("diagnosis_reports")
      .select("attempt_id, diagnosed_at, schema_version")
      .eq("profile_id", profileId)
      .order("diagnosed_at", { ascending: false });
    if (error) throw error;

    // 목록 화면은 payload 를 쓰지 않는다. 고른 열만 응답에 싣는다.
    const items = (data ?? []).map((row) => ({
      attempt_id: row.attempt_id,
      diagnosed_at: row.diagnosed_at,
      schema_version: row.schema_version,
    }));
    return c.json({ items } satisfies z.output<typeof reportsResponse>);
  })
  .all("/", methodNotAllowed("GET"));
