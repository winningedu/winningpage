// GET /api/console/students/overview?studentId=
//
// 컨설턴트의 학생종합현황표. 범위는 코칭 조회와 같고(범위 밖 404), 프리미엄 기관이 아니면 404 다.
// 여는 일은 접근 로그에 남기고 남기지 못하면 500 이다.

import {
  consoleOverviewQuerySchema,
  type overviewSheetSchema,
} from "@winning/shared/premium/overview.js";
import type { z } from "zod";
import { writeConsoleAuditLog } from "#api/_lib/console/audit.js";
import { loadTenant } from "#api/_lib/console/directory.js";
import { displayNameFor } from "#api/_lib/console/maskName.js";
import { outOfScope } from "#api/_lib/console/scope.js";
import { requireScopedEnrollment } from "#api/_lib/console/studentScope.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { buildOverviewSheet } from "#api/_lib/premium/overviewSheet.js";

const guard = consoleAuth({
  unhandledMessage: "종합현황표를 불러오지 못했습니다.",
  logLabel: "[console/students/overview]",
  headers: { "Cache-Control": "no-store" },
});

export const studentOverview = consoleFactory
  .createApp()
  .get("/", guard, validate("query", consoleOverviewQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { studentId } = c.req.valid("query");

    const { isPremium } = await loadTenant(admin, actor.tenantId);
    if (!isPremium) throw outOfScope();
    await requireScopedEnrollment(admin, actor, studentId, {
      includeExtra: true,
    });
    const sheet = await buildOverviewSheet(admin, {
      studentId,
      tenantId: actor.tenantId,
      viewer: { kind: "consultant" },
    });
    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      { action: "view", resourceKey: "premiumOverview", targetId: studentId },
    );
    sheet.student.name = displayNameFor(actor, sheet.student.name);
    return c.json(sheet satisfies z.output<typeof overviewSheetSchema>, 200);
  })
  .all("/", methodNotAllowed("GET"));
