// POST /api/auth/first-login  { identifier, tempPassword, password }
//
// 발급 계정이 임시 비밀번호로 새 비밀번호를 정하고 바로 로그인한다. 세션은 새 비밀번호를 정한 뒤에만 준다.
//
//   200 { session, mustChangePassword, isTeacher }
//   400 VALIDATION_FAILED, CLIENT_IP_MISSING, PASSWORD_* / 401 INVALID { failCount }
//   403 TEMP_PASSWORD_EXPIRED / 409 FIRST_LOGIN_RETRY, PASSWORD_SET_SIGN_IN, REISSUE_NEEDED
//   429 LOCKED (Retry-After) / 503 RETRY

import { firstLoginBody } from "@winning/shared/auth/first-login.js";
import {
  LOGIN_CLIENT_IP_MISSING_MESSAGE,
  LOGIN_ERROR,
  type loginResponseSchema,
} from "@winning/shared/auth/login.js";
import type { z } from "zod";
import { createLoginAuthClient } from "#api/_lib/auth/login.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import { firstLogin as runFirstLogin } from "#api/_lib/issued-account/firstLogin.js";
import { getClientIp } from "#api/_lib/phoneCode.js";

const guard = publicRoute({
  unhandledMessage: "잠시 후 다시 시도해 주세요.",
  logLabel: "[auth/first-login]",
  headers: { "Cache-Control": "no-store" },
});

export const firstLogin = publicFactory
  .createApp()
  .post("/", guard, validate("json", firstLoginBody), async (c) => {
    const ip = getClientIp({ headers: nodeHeaders(c) });
    if (!ip) {
      throw new ProblemError(
        400,
        LOGIN_CLIENT_IP_MISSING_MESSAGE,
        LOGIN_ERROR.CLIENT_IP_MISSING,
      );
    }
    const authClient = createLoginAuthClient(ip);

    const result = await runFirstLogin(c.var.supabaseAdmin(), {
      ...c.req.valid("json"),
      ip,
      signIn: async (email, password) =>
        authClient.auth.signInWithPassword({ email, password }),
    });

    if (!result.ok) {
      if (result.retryAfterSeconds !== undefined) {
        c.header("Retry-After", String(result.retryAfterSeconds));
      }
      throw new ProblemError(
        result.status,
        result.message,
        result.code,
        result.extra,
      );
    }
    return c.json({
      session: result.session,
      mustChangePassword: result.mustChangePassword,
      isTeacher: result.isTeacher,
    } satisfies z.output<typeof loginResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
