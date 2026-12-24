// PUT /api/console/counsel-status { studentId, status }
//
// W10 상담 상태 정하기(교 #51, 결정 2). 상태는 unset(미지정), scheduled(상담예정), done(상담완료), needed(상담필요)
// 중 하나를 절대값으로 정한다. 담임은 담당 학급의 중3, 고3 학생만, 학교 관리자와 본사 대행은 기관 전체다.
// 범위 밖, 다른 기관, 현재 학년도 재학생이 아니거나 중3과 고3이 아닌 학생은 404 로 숨긴다. 상태는 기관, 학생, 학년도별 한 행이고(결정 64)
// 현재 학년도 행을 정한다. 같은 상태를 다시 보내면 상태 행은 쓰지 않아 변경 일자가 움직이지 않고 같은 성공이다(감사 기록에는 unchanged 로 남긴다).
// 이전 값 읽기와 쓰기는 fn_set_counsel_status 한 번이라 동시 요청에도 감사 기록의 from 이 맞고, 접근 로그를 남기지 못하면 500 이다.

import type { Database } from "@winning/core/db/database.types.js";
import { ADMISSION_GRADES } from "@winning/shared/console/admission-coaching.js";
import {
  counselStatusRequestSchema,
  type counselStatusResponseSchema,
} from "@winning/shared/console/counsel-status.js";
import type { z } from "zod";
import { writeConsoleAuditLog } from "#api/_lib/console/audit.js";
import { loadTenant } from "#api/_lib/console/directory.js";
import { outOfScope } from "#api/_lib/console/scope.js";
import { requireScopedEnrollment } from "#api/_lib/console/studentScope.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";

type SetCounselStatusRow =
  Database["public"]["Functions"]["fn_set_counsel_status"]["Returns"][number];

const guard = consoleAuth({
  unhandledMessage: "상담 상태를 저장하지 못했습니다.",
  logLabel: "[console/counsel-status]",
  headers: { "Cache-Control": "no-store" },
});

export const counselStatus = consoleFactory
  .createApp()
  .put("/", guard, validate("json", counselStatusRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { studentId, status: next } = c.req.valid("json");

    const enrollment = await requireScopedEnrollment(admin, actor, studentId, {
      includeExtra: true,
    });
    if (
      !enrollment.grade ||
      !(ADMISSION_GRADES as readonly string[]).includes(enrollment.grade)
    ) {
      throw outOfScope();
    }

    // 이전 값을 읽고 바꾸는 일을 DB 함수 한 번에 한다. 동시 요청이 같은 이전 값을 읽어 감사 기록이 어긋나지 않는다.
    const { schoolYear } = await loadTenant(admin, actor.tenantId);
    const { data, error } = await admin.rpc("fn_set_counsel_status", {
      p_tenant_id: actor.tenantId,
      p_student_id: studentId,
      p_school_year: schoolYear,
      p_status: next,
      p_changed_by: actor.teacherId,
    });
    const rows: SetCounselStatusRow[] | null = data;
    const result = rows?.[0];
    if (error || !result) throw new Error("counsel status set failed");

    // 바뀐 것이 없으면 행은 그대로이고, 앞선 요청이 감사 기록에서 실패했을 수 있어 기록은 다시 남긴다.
    const before: string = result.previous_status;
    const changedAt: string | null = result.status_changed_at;
    await writeConsoleAuditLog(
      {
        supabaseAdmin: admin,
        userId: c.var.userId,
        user: c.var.user,
        console: actor,
      },
      {
        action: "update",
        resourceKey: "counselStatus",
        targetId: studentId,
        meta:
          before === next
            ? { from: before, to: next, unchanged: true }
            : { from: before, to: next },
      },
    );
    return c.json({
      status: next,
      changedAt,
    } satisfies z.output<typeof counselStatusResponseSchema>);
  })
  .all("/", methodNotAllowed("PUT"));
