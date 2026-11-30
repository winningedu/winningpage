// POST /api/console/teachers/register  { name, phone, classes: [{ grade, name, groupId? }] }
//
// 담임 선생님 한 명 등록(W14b). 같은 사람(기관, 이름, 전화번호)이면 학급만 더한다.
// 새 계정을 만들면 임시 비밀번호를 응답에 한 번만 싣는다(안내 파일용). 저장하거나 로그에 남기지 않는다.
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import { TEACHER_ERROR } from "../../../../shared/console/contract.js";
import {
  registerRequestSchema,
  type registerResponseSchema,
} from "../../../../shared/console/teachers/register.js";
import type { Tables } from "../../../../src/types/database.types.js";
import {
  hasMixedClassForSchool,
  parseRegisterBody,
  RpcError,
  registerResponseBody,
  registerTeacherWithAccount,
  teacherDbProblem,
} from "../../../_lib/console/teacherAccounts.js";
import { badRequest } from "../../../_lib/console/teacherManage.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

type ExistingPhoneHolder = Pick<Tables<"teachers">, "login_id" | "deleted_at">;

const INVALID_MESSAGE = "이름, 전화번호, 반을 확인해 주세요.";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "선생님을 등록하지 못했습니다.",
  logLabel: "[console/teachers/register]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersRegister = consoleFactory
  .createApp()
  .post("/", guard, validate("json", registerRequestSchema), async (c) => {
    const body = parseRegisterBody(c.req.valid("json"));
    if (!body) throw badRequest(INVALID_MESSAGE);
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    if (await hasMixedClassForSchool(admin, actor.tenantId, body.classes)) {
      throw badRequest(INVALID_MESSAGE);
    }

    let result: Awaited<ReturnType<typeof registerTeacherWithAccount>>;
    try {
      result = await registerTeacherWithAccount(
        {
          supabaseAdmin: admin,
          userId: c.var.userId,
          user: c.var.user,
          console: actor,
        },
        { tenantId: actor.tenantId, role: "homeroom", ...body },
      );
    } catch (error) {
      // 전화번호가 다른 이름의 선생님과 겹치면 그 선생님의 아이디를 함께 알린다(W14b error, 사 #124).
      // 이 라우트는 학교 관리자 전용이고 같은 기관의 교사만 찾으므로 다른 기관 정보는 새지 않는다.
      if (error instanceof RpcError && error.code === "WC075") {
        const { data } = await admin
          .from("teachers")
          .select("login_id, deleted_at")
          .eq("tenant_id", actor.tenantId)
          .eq("phone", body.phone);
        const holders: ExistingPhoneHolder[] = data ?? [];
        const existing = holders.find((t) => !t.deleted_at && t.login_id);
        throw new ProblemError(
          409,
          "다른 이름의 선생님이 이미 쓰는 전화번호입니다.",
          TEACHER_ERROR.PHONE_IN_USE,
          existing ? { existingLoginId: existing.login_id } : undefined,
        );
      }
      throw teacherDbProblem(error) ?? error;
    }

    const { ok: _ok, ...created } = registerResponseBody(result);
    return c.json(created satisfies z.output<typeof registerResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
