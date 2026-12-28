// GET /api/premium/report?service=&id=&studentId=
//
// MY서비스의 "보기"가 여는 저장 리포트 하나. MY서비스가 그 사람에게 보여 주는 목록에 있는 (service, id) 만 본문을 읽는다.
// 목록에 없으면 남의 것인지, 끝나지 않은 것인지, 볼 수 없는 기간의 것인지 알려 주지 않고 같은 404 다.

import {
  premiumReportViewQuerySchema,
  type premiumReportViewSchema,
} from "@winning/shared/premium/reportView.js";
import type { z } from "zod";
import { loadServiceReport } from "#api/_lib/console/serviceReport.js";
import { mustRead } from "#api/_lib/db/must.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { premiumMember, readViewedStudent } from "#api/_lib/premium/access.js";
import { loadViewableReports } from "#api/_lib/premium/viewableReports.js";

const guard = user({
  unhandledMessage: "리포트를 불러오지 못했어요.",
  logLabel: "[premium/report]",
  headers: { "Cache-Control": "no-store" },
});

export const report = userFactory
  .createApp()
  .get(
    "/",
    guard,
    premiumMember(),
    validate("query", premiumReportViewQuerySchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const query = c.req.valid("query");
      const { service, id } = query;
      const { studentId, parentId } = await readViewedStudent(
        db,
        c.var.user.id,
        query.studentId,
      );
      const reports = await loadViewableReports(db, studentId, parentId);
      if (!reports.some((r) => r.service === service && r.id === id)) {
        throw notFound("자료");
      }
      const [view, profile] = await Promise.all([
        loadServiceReport(db, service, studentId, id),
        mustRead<{ name: string | null } | null>(
          db.from("profiles").select("name").eq("id", studentId).maybeSingle(),
          "premium student name",
        ),
      ]);
      if (!view) throw notFound("자료");
      return c.json(
        {
          ...view,
          studentName: profile?.name ?? null,
        } as z.output<typeof premiumReportViewSchema>,
        200,
      );
    },
  )
  .all("/", methodNotAllowed("GET"));
