// POST /api/console/change-password  { currentPassword, newPassword }
//
// 로그인한 교사의 비밀번호 변경(W18a, 교 #208, 설계 P9). 현재 비밀번호 확인은 로그인과 같은 잠금 흐름
// (attemptLogin)을 거쳐 틀리면 실패 횟수에 들어가고 5회째에 10분 잠긴다. 맞으면 Auth 비밀번호를 바꾸고
// 새 비밀번호로 만든 세션을 돌려주고(클라이언트가 setSession) 그 세션 외의 세션은 모두 끝낸다. 비밀번호는 저장하거나 로그에 남기지 않는다.
// 잠금(429)은 Retry-After 헤더와 같은 값을 retryAfterSeconds 로 싣는다.
// 권한: 로그인한 교사(임시 비밀번호 상태는 first-password 를 쓴다).

import type { z } from "zod";
import {
  changePasswordRequestSchema,
  type changePasswordResponseSchema,
} from "../../../shared/console/change-password.js";
import { CONSOLE_ERROR } from "../../../shared/console/contract.js";
import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import { attemptLogin, createLoginAuthClient } from "../../_lib/auth/login.js";
import { writeConsoleAuditLog } from "../../_lib/console/audit.js";
import {
  checkNewPassword,
  PASSWORD_RULE_MESSAGES,
  RpcError,
  syntheticEmail,
  TEACHERS_RESOURCE_KEY,
} from "../../_lib/console/teacherAccounts.js";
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
  unhandledMessage: "비밀번호를 바꾸지 못했습니다.",
  logLabel: "[console/change-password]",
  headers: { "Cache-Control": "no-store" },
});

export const changePassword = consoleFactory
  .createApp()
  .post(
    "/",
    guard,
    validate("json", changePasswordRequestSchema),
    async (c) => {
      const actor = c.var.consoleActor;
      const { currentPassword, newPassword } = c.req.valid("json");
      const loginId = actor.loginId;
      if (!actor.teacherId || !loginId) {
        throw new ProblemError(
          403,
          "선생님 계정만 사용할 수 있습니다.",
          PROBLEM_CODE.FORBIDDEN,
        );
      }

      const violation = checkNewPassword(newPassword);
      if (violation) {
        throw new ProblemError(
          400,
          PASSWORD_RULE_MESSAGES[violation],
          violation,
        );
      }

      if (newPassword === currentPassword) {
        throw new ProblemError(
          400,
          "현재 비밀번호와 다른 비밀번호를 입력해 주세요.",
          CONSOLE_ERROR.PASSWORD_SAME_AS_CURRENT,
        );
      }

      const admin = c.var.supabaseAdmin;
      const ip = getClientIp({ headers: nodeHeaders(c) });
      const authClient = createLoginAuthClient(ip);
      const login = await attemptLogin(admin, {
        identifier: loginId,
        password: currentPassword,
        ip,
        signIn: async (email, password) =>
          authClient.auth.signInWithPassword({ email, password }),
      });
      if (!login.ok) {
        if (login.retryAfterSeconds !== undefined) {
          c.header("Retry-After", String(login.retryAfterSeconds));
        }
        throw new ProblemError(login.status, login.message, login.code, {
          ...login.extra,
          ...(login.retryAfterSeconds !== undefined && {
            retryAfterSeconds: login.retryAfterSeconds,
          }),
        });
      }

      const { error: updateError } = await admin.auth.admin.updateUserById(
        c.var.user.id,
        { password: newPassword },
      );
      if (updateError && isPwnedAuthError(updateError)) {
        throw new ProblemError(
          400,
          PWNED_PASSWORD_MESSAGE,
          PASSWORD_PWNED_CODE,
        );
      }
      if (updateError) throw new Error("password update failed");

      const { error: stampError } = await admin.rpc("fn_teacher_password_set", {
        p_teacher_id: actor.teacherId,
        p_tenant: actor.tenantId,
      });
      if (stampError)
        throw new RpcError("fn_teacher_password_set", stampError.code);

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
          meta: { kind: "change" },
        },
      );

      const { data, error } = await authClient.auth.signInWithPassword({
        email: syntheticEmail(loginId),
        password: newPassword,
      });
      if (error || !data.session)
        throw new Error("session after change failed");
      // 새 세션만 남긴다. 이전 기기 세션과 현재 비밀번호 확인용 세션은 여기서 끝낸다.
      const { error: signOutError } = await admin.auth.admin.signOut(
        data.session.access_token,
        "others",
      );
      if (signOutError) throw new Error("sign out others failed");
      return c.json({
        session: {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_at: data.session.expires_at ?? 0,
        },
      } satisfies z.output<typeof changePasswordResponseSchema>);
    },
  )
  .all("/", methodNotAllowed("POST"));
