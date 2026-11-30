// POST /api/signup/email-state  { email }
//
// 이메일 인증 전에 가입 상태(없음, 가입 중단, 인증 완료 중단, 가입 완료)를 본다. 계정이 없는 상태라 인증이 없다.
// check_email_signup_state 는 anon 에게 열려 있던 함수라 그대로 로그인 없이 부른다. 계약은 shared/signup/email-state.ts 다.
//
//   200 { state }

import type { z } from "zod";
import {
  emailStateBody,
  type emailStateResponseSchema,
} from "../../../shared/signup/email-state.js";
import { publicFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";
import { validate } from "../../_lib/hono/validate.js";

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
    const { data, error } = await c.var
      .supabaseAdmin()
      .rpc("check_email_signup_state", { p_email: email });
    if (error) throw new Error(error.message, { cause: error });
    return c.json({ state: data } satisfies z.output<
      typeof emailStateResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
