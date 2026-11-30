// POST /api/signup/complete-profile
// Authorization: Bearer <access_token>
//
// 위닝 가입 완료. complete_signup_profile 은 auth.uid() 로 본인을 정하는 SECURITY DEFINER 함수이고 authenticated 에게만
// 열려 있다. 그래서 service_role 이 아니라 호출자 토큰의 클라이언트로 불러 함수 자신의 검사가 판정하게 한다.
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
  SIGNUP_PROFILE_ERROR,
} from "../../../shared/signup/complete-profile.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

const guard = user({
  unhandledMessage:
    "회원 정보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  logLabel: "[signup/complete-profile]",
  headers: { "Cache-Control": "no-store" },
});

export const completeProfile = userFactory
  .createApp()
  .post("/", guard, validate("json", completeProfileBody), async (c) => {
    const body = c.req.valid("json");
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "complete_signup_profile",
      {
        p_name: body.name,
        p_username: body.username,
        p_phone: body.phone,
        p_email: body.email,
        p_region: body.region,
        p_school_type: body.schoolType,
        p_school_name: body.schoolName,
        p_member_type: body.memberType,
        p_terms_service_agreed: body.termsServiceAgreed,
        p_privacy_required_agreed: body.privacyRequiredAgreed,
        p_identity_required_agreed: body.identityRequiredAgreed,
        p_privacy_optional_agreed: body.privacyOptionalAgreed,
        p_marketing_agreed: body.marketingAgreed,
        p_ads_agreed: body.adsAgreed,
        // 빠진 칸은 키를 빼서 RPC 의 DEFAULT 가 쓰이게 한다.
        ...(body.guardianPhone !== undefined && {
          p_guardian_phone: body.guardianPhone,
        }),
        ...(body.guardianConsent !== undefined && {
          p_guardian_consent: body.guardianConsent,
        }),
        ...(body.identityRequestId !== undefined && {
          p_identity_request_id: body.identityRequestId,
        }),
        ...(body.birthDate !== undefined && { p_birth_date: body.birthDate }),
        ...(body.gender !== undefined && { p_gender: body.gender }),
        ...(body.orgCode !== undefined && { p_org_code: body.orgCode }),
      },
    );
    if (error) {
      throw new ProblemError(
        400,
        error.message,
        SIGNUP_PROFILE_ERROR.REJECTED,
        { sqlstate: error.code },
      );
    }
    // RPC 는 { ok, link_code } jsonb 를 준다. ok 가 아니면 저장 결과를 믿을 수 없다.
    if (
      typeof data !== "object" ||
      data === null ||
      !("ok" in data) ||
      !data.ok
    ) {
      throw new ProblemError(
        500,
        "회원 정보 저장 결과를 확인할 수 없습니다. 다시 시도해 주세요.",
        SIGNUP_PROFILE_ERROR.RESULT_UNREADABLE,
      );
    }
    const linkCode = "link_code" in data ? data.link_code : null;
    return c.json({
      linkCode: typeof linkCode === "string" ? linkCode : null,
    } satisfies z.output<typeof completeProfileResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
