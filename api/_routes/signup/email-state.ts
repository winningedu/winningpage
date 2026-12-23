// POST /api/signup/email-state  { email }
//
// 이메일 인증 전에 가입 상태(없음, 가입 중단, 인증 완료 중단, 가입 완료)를 본다. 계정이 없는 상태라 인증이 없다.
// check_email_signup_state 는 service_role 전용이라(anon, authenticated EXECUTE 회수) 이 라우트만 부른다. 계약은 packages/shared/signup/email-state.ts 다.
// 가입 여부를 캐는 대량 조회를 막으려고 IP 당 1시간 60회로 센다. 브라우저는 "인증번호 보내기" 한 번에 한 번 부르고,
// 한 학교 NAT 뒤 한 반이 함께 가입해도 걸리지 않을 만큼 넉넉하게 잡았다.
//
//   200 { state }
//   400 CLIENT_IP_MISSING / VALIDATION_FAILED
//   429 RATE_LIMITED

import {
  EMAIL_STATE_ERROR,
  EMAIL_STATE_RATE_LIMITED_MESSAGE,
  emailStateBody,
  type emailStateResponseSchema,
} from "@winning/shared/signup/email-state.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import { takeIpAttempt } from "#api/_lib/ipAttempt.js";
import { getClientIp } from "#api/_lib/phoneCode.js";

const EMAIL_STATE_IP_LIMIT = {
  scope: "signup_email_state",
  max: 60,
  windowSeconds: 3600,
};

const guard = publicRoute({
  unhandledMessage:
    "이메일 중복확인 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.",
  logLabel: "[signup/email-state]",
  headers: { "Cache-Control": "no-store" },
});

export const emailState = publicFactory
  .createApp()
  .post("/", guard, validate("json", emailStateBody), async (c) => {
    const { email } = c.req.valid("json");
    const ip = getClientIp({ headers: nodeHeaders(c) });
    if (!ip) {
      throw new ProblemError(
        400,
        "요청 위치를 확인할 수 없어요.",
        EMAIL_STATE_ERROR.CLIENT_IP_MISSING,
      );
    }
    const admin = c.var.supabaseAdmin();
    if (!(await takeIpAttempt(admin, ip, EMAIL_STATE_IP_LIMIT))) {
      throw new ProblemError(
        429,
        EMAIL_STATE_RATE_LIMITED_MESSAGE,
        EMAIL_STATE_ERROR.RATE_LIMITED,
      );
    }
    const { data, error } = await admin.rpc("check_email_signup_state", {
      p_email: email,
    });
    if (error) throw new Error(error.message, { cause: error });
    return c.json({ state: data } satisfies z.output<
      typeof emailStateResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
