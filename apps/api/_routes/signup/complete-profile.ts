// POST /api/signup/complete-profile
// Authorization: Bearer <access_token>
//
// 위닝 가입 완료. 호출자 토큰으로 complete_signup_profile 을 부른다(apps/api/_lib/signup/completeProfile.ts).
// 계약은 packages/shared/signup/complete-profile.ts 다.
//
//   200 { linkCode }
//   400 TIME_ZONE_REQUIRED (X-Time-Zone 헤더 없음)
//   400 SIGNUP_PROFILE_REJECTED { sqlstate }  (detail 은 RPC 가 raise 한 문구)
//   401 UNAUTHENTICATED
//   500 SIGNUP_PROFILE_RESULT_UNREADABLE

import {
  completeProfileBody,
  type completeProfileResponseSchema,
} from "@winning/shared/signup/complete-profile.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { completeSignupProfile } from "#api/_lib/signup/completeProfile.js";
import { recordSignupTimeZone } from "#api/_lib/signup/signupTimeZone.js";

const guard = user({
  unhandledMessage:
    "회원 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  logLabel: "[signup/complete-profile]",
  headers: { "Cache-Control": "no-store" },
});

export const completeProfile = userFactory
  .createApp()
  .post("/", guard, validate("json", completeProfileBody), async (c) => {
    await recordSignupTimeZone(
      c.var.supabaseAdmin,
      c.var.user.id,
      c.var.timeZone,
    );
    const linkCode = await completeSignupProfile(
      c.var.token,
      c.req.valid("json"),
    );
    return c.json({ linkCode } satisfies z.output<
      typeof completeProfileResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
