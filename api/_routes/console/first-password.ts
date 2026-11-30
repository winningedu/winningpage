// POST /api/console/first-password  { password }
//
// 첫 비밀번호 설정(W2, 교 #16, 사 #130). 임시 비밀번호 상태의 교사 본인만 쓸 수 있다.
// 순서: 규칙 검사 -> Auth 비밀번호 교체 -> 새 비밀번호로 다시 로그인 -> 그 세션 외 로그아웃 -> DB 임시 상태 해제 -> 감사 로그.
// 관리자 API 의 비밀번호 교체는 요청을 보낸 세션을 포함해 사용자의 모든 세션을 끝낸다. 그래서 요청에 쓴 토큰으로는
// signOut 할 수 없고, 새 비밀번호로 만든 세션을 응답으로 돌려주면 클라이언트가 setSession 한다(change-password 와 같다).
// 다른 라우트와 달리 Auth 를 먼저 바꾼다. 반대로 하면 DB 만 해제되고 Auth 교체가 실패했을 때
// 임시 비밀번호가 변경 강제 없이 계속 유효해진다. 이 순서면 실패해도 변경 강제가 남아 같은 요청을 다시 보내면 된다.
// 권한: 로그인한 교사(임시 비밀번호 상태 허용, allowMustChange).

import type { z } from "zod";
import { CONSOLE_ERROR } from "../../../shared/console/contract.js";
import {
  firstPasswordRequestSchema,
  type firstPasswordResponseSchema,
} from "../../../shared/console/first-password.js";
import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import { createLoginAuthClient } from "../../_lib/auth/login.js";
import { writeConsoleAuditLog } from "../../_lib/console/audit.js";
import {
  checkNewPassword,
  PASSWORD_RULE_MESSAGES,
  RpcError,
  syntheticEmail,
  TEACHERS_RESOURCE_KEY,
  verifyTempPassword,
} from "../../_lib/console/teacherAccounts.js";
import {
  AuthSyncError,
  teacherProblem,
} from "../../_lib/console/teacherManage.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { nodeHeaders } from "../../_lib/hono/request.js";
import { validate } from "../../_lib/hono/validate.js";
import { getClientIp } from "../../_lib/phoneCode.js";
import {
  isPwnedAuthError,
  PASSWORD_PWNED_CODE,
  PWNED_PASSWORD_MESSAGE,
} from "../../_lib/pwnedPassword.js";

const guard = consoleAuth({
  allowMustChange: true,
  unhandledMessage: "비밀번호를 설정하지 못했습니다.",
  logLabel: "[console/first-password]",
  headers: { "Cache-Control": "no-store" },
});

export const firstPassword = consoleFactory
  .createApp()
  .post("/", guard, validate("json", firstPasswordRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const loginId = actor.loginId;
    if (!actor.teacherId || !loginId) {
      throw new ProblemError(
        403,
        "선생님 계정만 사용할 수 있습니다.",
        PROBLEM_CODE.FORBIDDEN,
      );
    }
    if (!actor.mustChangePassword) {
      throw new ProblemError(
        409,
        "이미 비밀번호를 설정한 계정입니다.",
        CONSOLE_ERROR.NOT_REQUIRED,
      );
    }
    const { password } = c.req.valid("json");
    const violation = checkNewPassword(password);
    if (violation) {
      throw new ProblemError(400, PASSWORD_RULE_MESSAGES[violation], violation);
    }
    const admin = c.var.supabaseAdmin;

    const { data: teacher, error: readError } = await admin
      .from("teachers")
      .select("temp_password_hash")
      .eq("id", actor.teacherId)
      .maybeSingle();
    if (readError || !teacher)
      throw new RpcError("teacher read", readError?.code);
    if (
      teacher.temp_password_hash &&
      (await verifyTempPassword(password, teacher.temp_password_hash))
    ) {
      throw new ProblemError(
        400,
        "임시 비밀번호와 다른 비밀번호를 입력해 주세요.",
        CONSOLE_ERROR.PASSWORD_SAME_AS_TEMP,
      );
    }

    try {
      const { error: authError } = await admin.auth.admin.updateUserById(
        c.var.user.id,
        { password },
      );
      if (authError && isPwnedAuthError(authError)) {
        throw new ProblemError(
          400,
          PWNED_PASSWORD_MESSAGE,
          PASSWORD_PWNED_CODE,
        );
      }
      if (authError) throw new AuthSyncError("password");

      // 교체로 모든 세션이 끝났으므로 새 비밀번호로 다시 로그인해 새 세션만 남긴다. DB 임시 상태 해제보다
      // 먼저 해서 실패해도 변경 강제가 남아 같은 요청을 다시 보내면 된다.
      const { data: signedIn, error: signInError } =
        await createLoginAuthClient(
          getClientIp({ headers: nodeHeaders(c) }),
        ).auth.signInWithPassword({
          email: syntheticEmail(loginId),
          password,
        });
      const session = signedIn?.session;
      if (signInError || !session) throw new AuthSyncError("signIn");
      const { error: signOutError } = await admin.auth.admin.signOut(
        session.access_token,
        "others",
      );
      if (signOutError) throw new AuthSyncError("signOut");

      const { error } = await admin.rpc("fn_teacher_password_set", {
        p_teacher_id: actor.teacherId,
        p_tenant: actor.tenantId,
      });
      if (error) throw new RpcError("fn_teacher_password_set", error.code);

      await writeConsoleAuditLog(
        {
          supabaseAdmin: admin,
          userId: c.var.user.id,
          user: c.var.user,
          console: actor,
        },
        {
          action: "password_set",
          resourceKey: TEACHERS_RESOURCE_KEY,
          targetId: actor.teacherId,
          meta: { kind: "first" },
        },
      );
      return c.json({
        session: {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_at: session.expires_at ?? 0,
        },
      } satisfies z.output<typeof firstPasswordResponseSchema>);
    } catch (error) {
      throw teacherProblem(error) ?? error;
    }
  })
  .all("/", methodNotAllowed("POST"));
