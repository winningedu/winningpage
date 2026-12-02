// POST /api/signup/complete-profile
// Authorization: Bearer <access_token>
//
// 위닝 가입 완료. 호출자 토큰으로 complete_signup_profile 을 부른다(api/_lib/signup/completeProfile.ts).
// 계약은 shared/signup/complete-profile.ts 다.
//
//   200 { linkCode }
//   400 SIGNUP_PROFILE_REJECTED { sqlstate }  (detail 은 RPC 가 raise 한 문구)
//   401 UNAUTHENTICATED
//   500 SIGNUP_PROFILE_RESULT_UNREADABLE

import type { z } from "zod";
import {
  completeProfileBody,
  type completeProfileResponseSchema,
} from "../../../shared/signup/complete-profile.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { completeSignupProfile } from "../../_lib/signup/completeProfile.js";

const guard = user({
  unhandledMessage:
    "회원 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  logLabel: "[signup/complete-profile]",
  headers: { "Cache-Control": "no-store" },
});

export const completeProfile = userFactory
  .createApp()
  .post("/", guard, validate("json", completeProfileBody), async (c) => {
    const linkCode = await completeSignupProfile(
      c.var.token,
      c.req.valid("json"),
    );
    return c.json({ linkCode } satisfies z.output<
      typeof completeProfileResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
