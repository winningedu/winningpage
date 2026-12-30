// GET /api/premium/overview?studentId=
//
// 학생 본인과 계약 학부모의 학생종합현황표. 학부모에게 무엇을 담을지는 buildOverviewSheet 가 정한다.

import { PREMIUM_ACCESS_CODE } from "@winning/shared/premium/access.js";
import {
  memberOverviewQuerySchema,
  type overviewSheetSchema,
} from "@winning/shared/premium/overview.js";
import type { z } from "zod";
import { mustRead } from "#api/_lib/db/must.js";
import { isParentOfChild } from "#api/_lib/growth/report/parentAccess.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { premiumMember, readPremiumAccess } from "#api/_lib/premium/access.js";
import { buildOverviewSheet } from "#api/_lib/premium/overviewSheet.js";

const guard = user({
  unhandledMessage: "종합현황표를 불러오지 못했어요.",
  logLabel: "[premium/overview]",
  headers: { "Cache-Control": "no-store" },
});

const forbidden = () =>
  new ProblemError(
    403,
    "볼 수 없는 학생이에요.",
    PREMIUM_ACCESS_CODE.NOT_MEMBER,
  );

export const overview = userFactory
  .createApp()
  .get(
    "/",
    guard,
    premiumMember(),
    validate("query", memberOverviewQuerySchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const userId = c.var.user.id;
      const studentId = c.req.valid("query").studentId ?? userId;
      const designation = await mustRead<{
        tenant_id: string;
        contract_parent_id: string | null;
      } | null>(
        db
          .from("premium_designations")
          .select("tenant_id, contract_parent_id")
          .eq("student_id", studentId)
          .is("released_at", null)
          .maybeSingle(),
        "premium designation",
      );
      if (!designation) throw forbidden();
      const isSelf = studentId === userId;
      if (!isSelf) {
        const allowed =
          designation.contract_parent_id === userId &&
          (await isParentOfChild(db, userId, studentId)) &&
          (await readPremiumAccess(db, studentId)).status === "member";
        if (!allowed) throw forbidden();
      }
      const sheet = await buildOverviewSheet(db, {
        studentId,
        tenantId: designation.tenant_id,
        viewer: isSelf
          ? { kind: "student" }
          : { kind: "parent", parentId: userId },
        viewerZone: c.var.timeZone,
      });
      return c.json(sheet satisfies z.output<typeof overviewSheetSchema>, 200);
    },
  )
  .all("/", methodNotAllowed("GET"));
