// PATCH /api/console/students/enrollment
//   { studentId, expectedVersion, grade, classId, number, reason?, applyYear? }
//
// 학적(학년, 학급, 번호) 수정. 담임은 담당 학급 학생만(W6b), 학교 관리자와 본사 대행은 기관 전체(W12, W13b).
// 범위 밖 학생과 담당 밖 학급으로의 이동은 404 로 숨긴다. 학급이 비어 있는 올해 학생(풀)은 담임도 자기 담당 학급으로만 배정한다(pool_assign).
// 이력과 version 검사는 fn_enrollment_update 가 한 트랜잭션으로 처리한다.

import type { Database, Tables } from "@winning/core/db/database.types.js";
import {
  enrollmentRequestSchema,
  type enrollmentResponseSchema,
} from "@winning/shared/console/students/enrollment.js";
import type { z } from "zod";
import { scheduleAfterResponse } from "#api/_lib/afterResponse.js";
import { writeConsoleAuditLog } from "#api/_lib/console/audit.js";
import { loadTenant } from "#api/_lib/console/directory.js";
import {
  enrollmentRpcProblem,
  loadOccupantContext,
} from "#api/_lib/console/enrollmentErrors.js";
import { assertInScope, outOfScope } from "#api/_lib/console/scope.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { sendConsultantChangeNotifications } from "#api/_lib/premium/notify.js";

type CurrentRow = Pick<
  Tables<"student_enrollments">,
  "tenant_id" | "class_id" | "grade" | "number"
>;

type UpdateRow =
  Database["public"]["Functions"]["fn_enrollment_update"]["Returns"][number];

const COLUMNS = "tenant_id, class_id, grade, number";

const guard = consoleAuth({
  unhandledMessage: "학적을 수정하지 못했습니다.",
  logLabel: "[console/students/enrollment]",
  headers: { "Cache-Control": "no-store" },
});

const badRequest = () =>
  new ProblemError(400, "입력 값을 확인해 주세요.", "BAD_REQUEST");

export const studentsEnrollment = consoleFactory
  .createApp()
  .patch("/", guard, validate("json", enrollmentRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const edit = c.req.valid("json");
    const reason = edit.reason ?? null;
    const applyYear = edit.applyYear ?? null;

    const { schoolYear: currentYear } = await loadTenant(admin, actor.tenantId);
    // P16: 올해와 다음 해만 고친다. 지난 학년도와 먼 미래는 막는다.
    const year = applyYear ?? currentYear;
    if (year !== currentYear && year !== currentYear + 1) throw badRequest();

    let scopedLookup = admin
      .from("student_enrollments")
      .select(COLUMNS)
      .eq("student_id", edit.studentId)
      .eq("school_year", String(year))
      .eq("tenant_id", actor.tenantId);
    if (actor.kind === "homeroom") {
      scopedLookup = scopedLookup.in("class_id", actor.classIds);
    }
    const { data: scoped, error: lookupError } =
      await scopedLookup.maybeSingle();
    if (lookupError) throw new Error("enrollment lookup failed");
    // 담임은 올해 학급이 비어 있는 풀 학생도 기관 안에서 찾아 담당 학급으로 배정할 수 있다.
    let current: CurrentRow | null = scoped;
    let homeroomPoolAssign = false;
    if (!current && actor.kind === "homeroom" && year === currentYear) {
      const { data: pooled, error: poolError } = await admin
        .from("student_enrollments")
        .select(COLUMNS)
        .eq("student_id", edit.studentId)
        .eq("school_year", String(year))
        .eq("tenant_id", actor.tenantId)
        .is("class_id", null)
        .maybeSingle();
      if (poolError) throw new Error("enrollment pool lookup failed");
      current = pooled;
      homeroomPoolAssign = !!pooled;
    }
    // 다음 해 행이 없으면 RPC 가 만든다(올해 학적과 담당 학급은 RPC 가 잠금 아래에서 확인한다).
    const creatingNextYear = !current && year === currentYear + 1;
    if (!creatingNextYear && !homeroomPoolAssign) {
      assertInScope(actor, {
        tenantId: current?.tenant_id ?? null,
        classId: current?.class_id ?? null,
      });
    }

    // 풀 배정은 담당 학급이 정해져야 한다. 학급을 비워 두는 요청은 없는 것처럼 404 로 숨긴다.
    if (homeroomPoolAssign && edit.classId === null) throw outOfScope();

    // 담임은 담당 학급 안으로만 옮긴다. 다른 교사의 학급은 없는 것처럼 404 로 숨긴다(RPC 도 한 번 더 막는다).
    if (edit.classId !== null) {
      assertInScope(actor, { tenantId: actor.tenantId, classId: edit.classId });
    }

    const kind =
      actor.kind === "homeroom"
        ? homeroomPoolAssign
          ? "pool_assign"
          : "homeroom_edit"
        : current?.class_id || creatingNextYear
          ? "admin_direct"
          : "pool_assign";

    const { data, error } = await admin.rpc("fn_enrollment_update", {
      p_student: edit.studentId,
      p_expected_version: edit.expectedVersion,
      p_to_grade: edit.grade,
      p_to_class_id: edit.classId,
      p_to_number: edit.number,
      p_kind: kind,
      p_reason: reason,
      p_apply_year: applyYear,
      p_actor: c.var.userId,
      p_tenant: actor.tenantId,
      p_allowed_class_ids: actor.kind === "homeroom" ? actor.classIds : null,
    });
    if (error) {
      const occupant =
        error.code === "WC077"
          ? await loadOccupantContext(admin, actor, edit.classId, edit.number)
          : undefined;
      const problem = enrollmentRpcProblem(error, occupant);
      if (problem) throw problem;
      throw new Error("fn_enrollment_update failed");
    }
    const rows: UpdateRow[] | null = data;
    const row = rows?.[0];
    if (!row) throw new Error("fn_enrollment_update returned no row");

    scheduleAfterResponse(() =>
      sendConsultantChangeNotifications(admin, {
        studentId: edit.studentId,
        tenantId: actor.tenantId,
        schoolYear: year,
        toClassId: edit.classId,
        baseVersion: edit.expectedVersion,
      }),
    );

    await writeConsoleAuditLog(
      {
        supabaseAdmin: admin,
        userId: c.var.userId,
        user: c.var.user,
        console: actor,
      },
      {
        action: "update",
        resourceKey: "studentEnrollment",
        targetId: edit.studentId,
        reason: reason ?? undefined,
        meta: {
          kind,
          schoolYear: year,
          from: {
            grade: current?.grade,
            classId: current?.class_id,
            number: current?.number,
          },
          to: { grade: edit.grade, classId: edit.classId, number: edit.number },
          version: row.version,
        },
      },
    );

    return c.json({
      enrollmentId: row.enrollment_id,
      version: row.version,
    } satisfies z.output<typeof enrollmentResponseSchema>);
  })
  .all("/", methodNotAllowed("PATCH"));
