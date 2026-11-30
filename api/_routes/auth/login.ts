// POST /api/auth/login  { identifier, password }
//
// 스쿨멘토와 위닝에듀가 함께 쓰는 서버 로그인. 아이디(또는 이메일)로 로그인하고 연속 실패를 센다.
// 설계: schoolmentor-notes/design-data-foundation.md 4절, 5.2절.
//
//   200 { session, mustChangePassword, isTeacher }
//   400 VALIDATION_FAILED
//   401 INVALID { failCount } / 403 EMAIL_NOT_CONFIRMED / 429 LOCKED (Retry-After) / 503 RETRY

import type { z } from "zod";
import {
  loginBody,
  type loginResponseSchema,
} from "../../../shared/auth/login.js";
import { attemptLogin, createLoginAuthClient } from "../../_lib/auth/login.js";
import { publicFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";
import { nodeHeaders } from "../../_lib/hono/request.js";
import { validate } from "../../_lib/hono/validate.js";
import { getClientIp } from "../../_lib/phoneCode.js";

const guard = publicRoute({
  unhandledMessage: "잠시 후 다시 시도해 주세요.",
  logLabel: "[auth/login]",
  headers: { "Cache-Control": "no-store" },
});

export const login = publicFactory
  .createApp()
  .post("/", guard, validate("json", loginBody), async (c) => {
    const { identifier, password } = c.req.valid("json");
    const ip = getClientIp({ headers: nodeHeaders(c) });
    const authClient = createLoginAuthClient(ip);

    const result = await attemptLogin(c.var.supabaseAdmin(), {
      identifier,
      password,
      ip,
      signIn: async (email, pw) =>
        authClient.auth.signInWithPassword({ email, password: pw }),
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
