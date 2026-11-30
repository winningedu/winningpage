// POST /api/console/enrollment-requests/decide  { changeId, approve, rejectReason? }
//
// 학생의 학적 변경 신청을 승인하거나 거절한다(W13, W13c).
// 승인자 판정(도착 학급 담임, 담임이 없으면 학교 관리자나 본사 대행), version 검사, 적용은
// fn_decide_enrollment_change 가 한 트랜잭션으로 처리한다. 다른 기관의 신청 id 는 404 로 숨긴다.
// 응답에는 토스트용 { studentName, to } 를 싣는다(이름은 담임만 실명). 번호 중복(409 NUMBER_TAKEN)에는
// 그 번호를 쓰는 학생(occupant)을 싣는다.

import type { z } from "zod";
import {
  decideRequestSchema,
  type decideResponseSchema,
} from "../../../../shared/console/enrollment-requests/decide.js";
import { allInOrder } from "../../../../src/lib/concurrency/allInOrder.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { loadSlotLabel } from "../../../_lib/console/directory.js";
import {
  enrollmentRpcProblem,
  loadOccupantContext,
} from "../../../_lib/console/enrollmentErrors.js";
import { displayNameFor } from "../../../_lib/console/maskName.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  unhandledMessage: "신청을 처리하지 못했습니다.",
  logLabel: "[console/enrollment-requests/decide]",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentRequestsDecide = consoleFactory
  .createApp()
  .post("/", guard, validate("json", decideRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { changeId, approve, rejectReason } = c.req.valid("json");

    const { data: change, error: lookupError } = await admin
      .from("enrollment_changes")
      .select("id, student_id, to_grade, to_class_id, to_number")
      .eq("id", changeId)
      .eq("tenant_id", actor.tenantId)
      .maybeSingle();
    if (lookupError) throw new Error("enrollment change lookup failed");
    if (!change) {
      throw new ProblemError(
        404,
        "신청을 찾을 수 없거나 이미 처리됐어요.",
        "REQUEST_NOT_FOUND",
      );
    }

    // 토스트에 쓸 학생 이름과 요청한 자리. 적용 뒤에 읽다가 실패하면 처리된 신청이 실패로 보이므로 먼저 읽는다.
    // 둘 다 신청 행만 있으면 읽을 수 있어 함께 시작하고, 오류는 예전 차례대로 본다(이름 읽기 실패가 먼저).
    const [{ data: student, error: studentError }, to] = await allInOrder(
      admin
        .from("profiles")
        .select("name")
        .eq("id", change.student_id)
        .maybeSingle(),
      loadSlotLabel(admin, actor.tenantId, {
        grade: change.to_grade,
        classId: change.to_class_id,
        number: change.to_number,
      }),
    );
    if (studentError) throw new Error("student lookup failed");

    const { data: status, error } = await admin.rpc(
      "fn_decide_enrollment_change",
      {
        p_change_id: changeId,
        p_approve: approve,
        p_reject_reason: rejectReason ?? null,
        p_actor: c.var.user.id,
      },
    );
    if (error) {
      const occupant =
        error.code === "WC077"
          ? await loadOccupantContext(
              admin,
              actor,
              change.to_class_id,
              change.to_number,
            )
          : undefined;
      throw (
        enrollmentRpcProblem(error, occupant) ??
        new Error("fn_decide_enrollment_change failed")
      );
    }
    if (typeof status !== "string") {
      throw new Error("fn_decide_enrollment_change returned no status");
    }

    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "update",
        resourceKey: "enrollmentRequest",
        targetId: changeId,
        reason: rejectReason ?? undefined,
        meta: { decision: status, studentId: change.student_id },
      },
    );

    return c.json({
      status,
      studentName: displayNameFor(actor, student?.name ?? ""),
      to,
    } satisfies z.output<typeof decideResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
