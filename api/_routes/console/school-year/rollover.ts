// POST /api/console/school-year/rollover  { toYear, rows?: [{ studentId, groupId?, className, number?, version? }], pendingRows?: [...] }
//
// 명단 적용(W11a). 학교 관리자와 본사 대행만, 기관은 행위자에서 정한다. 방식은 서버가 학년도로 정한다(rosterModeOf).
//   rollover 졸업, 진급, 학급 배정은 fn_roster_rollover 가 한 트랜잭션으로 처리하고, 같은 학년도로 다시
//            부르면 아무것도 바꾸지 않고 0 을 돌려준다(compare-and-set).
//   midyear  학년은 두고 명단에 있는 학생의 그룹, 반, 번호만 fn_roster_midyear 가 바꾼다. 몇 번이든 부를 수 있다.
//            rows 는 미리보기 때의 학적 version 을 실어야 하고, 그 사이 바뀐 학생이 있으면 409 다.
// pendingRows(가입 전 학생의 명단 줄)는 같은 트랜잭션에서 그 학년도의 기존 가입 전 명단을 갈아 끼운다.
// 감사 기록에는 이름을 남기지 않고 수만 남긴다.

import type { z } from "zod";
import {
  rolloverRequestSchema,
  type rolloverResponseSchema,
} from "../../../../shared/console/school-year/rollover.js";
import type { Database } from "../../../../src/types/database.types.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { loadTenant } from "../../../_lib/console/directory.js";
import { enrollmentRpcProblem } from "../../../_lib/console/enrollmentErrors.js";
import { rosterModeOf } from "../../../_lib/console/schoolYear.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

type RolloverCounts =
  Database["public"]["Functions"]["fn_roster_rollover"]["Returns"][number];
type MidyearCounts =
  Database["public"]["Functions"]["fn_roster_midyear"]["Returns"][number];

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "학년도를 넘기지 못했습니다.",
  logLabel: "[console/school-year/rollover]",
  headers: { "Cache-Control": "no-store" },
});

// 화면이 읽는 문구와 code 는 예전 그대로다(학년도가 그 사이 넘어갔을 때 이 토스트가 뜬다).
const badRequest = () =>
  new ProblemError(400, "입력 값을 확인해 주세요.", "BAD_REQUEST");

export const schoolYearRollover = consoleFactory
  .createApp()
  .post("/", guard, validate("json", rolloverRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { toYear, rows, pendingRows } = c.req.valid("json");
    const { schoolYear, timeZone, orgType } = await loadTenant(
      admin,
      actor.tenantId,
    );
    const { mode, toYear: expectedYear } = rosterModeOf(schoolYear, timeZone);
    const needVersion = mode === "midyear";
    // 학기 중 방식은 미리보기 때의 학적 version 이 있어야 한다.
    if (needVersion && rows?.some((r) => r.version === undefined)) {
      throw badRequest();
    }
    const parsedRows = (rows ?? []).map((r) => ({
      student_id: r.studentId,
      group_id: r.groupId ?? null,
      class_name: r.className,
      number: r.number ?? null,
      ...(needVersion && { version: r.version }),
      ...(r.mixed === true && { mixed: true }),
    }));
    const pending = (pendingRows ?? []).map((p) => ({
      name: p.name,
      grade: p.grade ?? null,
      group_id: p.groupId ?? null,
      class_name: p.className ?? null,
      number: p.number ?? null,
      ...(p.mixed === true && { mixed: true }),
    }));
    // 다학년 학급은 학원만 쓴다(DB 도 학교의 학년 없는 학급을 막는다).
    const usesMixed =
      parsedRows.some((r) => r.mixed) || pending.some((p) => p.mixed);
    if (toYear !== expectedYear || (usesMixed && orgType === "학교")) {
      throw badRequest();
    }

    const { data, error } =
      mode === "midyear"
        ? await admin.rpc("fn_roster_midyear", {
            p_tenant: actor.tenantId,
            p_rows: parsedRows,
            p_pending: pending,
            p_actor: c.var.user.id,
          })
        : await admin.rpc("fn_roster_rollover", {
            p_tenant: actor.tenantId,
            p_to_year: toYear,
            p_rows: parsedRows,
            p_pending: pending,
            p_actor: c.var.user.id,
          });
    if (error) {
      throw enrollmentRpcProblem(error) ?? new Error("roster apply failed");
    }
    const countRows: (RolloverCounts & MidyearCounts)[] | null = data;
    const counts = countRows?.[0];
    if (!counts) throw new Error("roster apply returned no row");

    const pendingCounts = {
      pendingStored: counts.pending_stored,
      pendingSkipped: counts.pending_skipped,
      pendingDeleted: counts.pending_deleted,
    };
    const result: z.output<typeof rolloverResponseSchema> =
      mode === "midyear"
        ? {
            mode,
            updated: counts.updated_count,
            skipped: counts.skipped_count,
            ...pendingCounts,
          }
        : {
            graduated: counts.graduated_count,
            promoted: counts.promoted_count,
            skipped: counts.skipped_count,
            assigned: counts.assigned_count,
            mode,
            ...pendingCounts,
          };
    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "update",
        resourceKey: "schoolYear",
        meta: { toYear, ...result },
      },
    );

    return c.json(result);
  })
  .all("/", methodNotAllowed("POST"));
