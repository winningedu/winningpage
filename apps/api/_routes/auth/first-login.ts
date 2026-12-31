// POST /api/auth/first-login  { identifier, tempPassword, password }
//
// 발급 계정이 임시 비밀번호로 새 비밀번호를 정하고 바로 로그인한다. 세션은 새 비밀번호를 정한 뒤에만 준다.
//
//   200 { session, mustChangePassword, isTeacher }
//   400 VALIDATION_FAILED, CLIENT_IP_MISSING, PASSWORD_* / 401 INVALID { failCount }
//   403 TEMP_PASSWORD_EXPIRED / 409 FIRST_LOGIN_RETRY, PASSWORD_SET_SIGN_IN, REISSUE_NEEDED
//   429 LOCKED (Retry-After), RATE_LIMITED / 503 RETRY
//
// 요청마다 scrypt 를 한 번 돌리므로 IP 당 10분 60회로 센다. 개원 첫날 한 사무실이나 학원 주소 뒤의 여러 회원이
// 한두 번씩 보내도 걸리지 않는 수다.

import {
  FIRST_LOGIN_ERROR,
  firstLoginBody,
} from "@winning/shared/auth/first-login.js";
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
import { takeIpAttempt } from "#api/_lib/ipAttempt.js";
import { firstLogin as runFirstLogin } from "#api/_lib/issued-account/firstLogin.js";
import { getClientIp } from "#api/_lib/phoneCode.js";

const FIRST_LOGIN_IP_LIMIT = {
  scope: "first-login",
  max: 60,
  windowSeconds: 600,
};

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
    const admin = c.var.supabaseAdmin();
    if (!(await takeIpAttempt(admin, ip, FIRST_LOGIN_IP_LIMIT))) {
      throw new ProblemError(
        429,
        "요청이 너무 많아요. 10분 뒤에 다시 시도해 주세요.",
        FIRST_LOGIN_ERROR.RATE_LIMITED,
      );
    }
    const authClient = createLoginAuthClient(ip);

    const result = await runFirstLogin(admin, {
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
