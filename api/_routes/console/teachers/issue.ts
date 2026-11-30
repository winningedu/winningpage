// POST /api/console/teachers/issue
//   { teacherId }                        계정이 없는 담임에게 계정 발급
//   { role: "school_admin", name, phone } 학교 관리자 발급(같은 사람이면 승격)
//
// W16b. 임시 비밀번호는 응답에 한 번만 싣고 저장하거나 로그에 남기지 않는다.
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import { TEACHER_ERROR } from "../../../../shared/console/contract.js";
import {
  issueRequestSchema,
  type issueResponseSchema,
} from "../../../../shared/console/teachers/issue.js";
import { outOfScope } from "../../../_lib/console/scope.js";
import {
  issueAccountForExistingTeacher,
  parseRegisterBody,
  registerResponseBody,
  registerTeacherWithAccount,
  teacherDbProblem,
} from "../../../_lib/console/teacherAccounts.js";
import { badRequest } from "../../../_lib/console/teacherManage.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "계정을 발급하지 못했습니다.",
  logLabel: "[console/teachers/issue]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersIssue = consoleFactory
  .createApp()
  .post("/", guard, validate("json", issueRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const auditCtx = {
      supabaseAdmin: c.var.supabaseAdmin,
      userId: c.var.userId,
      user: c.var.user,
      console: actor,
    };
    const raw = c.req.valid("json");

    if (raw.role === "school_admin") {
      const body = parseRegisterBody(raw);
      if (!body) throw badRequest("이름과 전화번호를 확인해 주세요.");
      try {
        const result = await registerTeacherWithAccount(auditCtx, {
          tenantId: actor.tenantId,
          role: "school_admin",
          name: body.name,
          phone: body.phone,
          classes: [],
        });
        const { ok: _ok, ...created } = registerResponseBody(result);
        return c.json(created satisfies z.output<typeof issueResponseSchema>);
      } catch (error) {
        throw teacherDbProblem(error) ?? error;
      }
    }

    if (raw.teacherId === "") throw badRequest("발급 대상을 확인해 주세요.");
    const result = await issueAccountForExistingTeacher(
      auditCtx,
      raw.teacherId,
    );
    if (result.status === "not_found") throw outOfScope();
    if (result.status === "account_exists") {
      throw new ProblemError(
        409,
        "이미 계정이 있습니다.",
        TEACHER_ERROR.ACCOUNT_EXISTS,
      );
    }
    return c.json({
      teacherId: raw.teacherId,
      loginId: result.loginId,
      tempPassword: result.issued.tempPassword,
    } satisfies z.output<typeof issueResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
