// 위닝 가입 완료 RPC(complete_signup_profile) 호출. POST /api/signup/complete-profile 과 카카오 가입(POST /api/auth/kakao/signup)이 함께 쓴다.
// complete_signup_profile 은 auth.uid() 로 본인을 정하는 SECURITY DEFINER 함수이고 authenticated 에게만 열려 있다.
// 그래서 service_role 이 아니라 가입자 토큰의 클라이언트로 불러 함수 자신의 검사가 판정하게 한다.

import {
  type completeProfileBody,
  SIGNUP_PROFILE_ERROR,
} from "@winning/shared/signup/complete-profile.js";
import type { z } from "zod";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

/**
 * 가입을 확정하고 연결 코드(없으면 null)를 준다.
 * 실패는 400 SIGNUP_PROFILE_REJECTED { sqlstate }(detail 은 RPC 가 raise 한 문구), 결과를 읽을 수 없으면 500 SIGNUP_PROFILE_RESULT_UNREADABLE 로 던진다.
 */
export async function completeSignupProfile(
  token: string,
  body: z.output<typeof completeProfileBody>,
): Promise<string | null> {
  const { data, error } = await createSupabaseUserClient(token).rpc(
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
    throw new ProblemError(400, error.message, SIGNUP_PROFILE_ERROR.REJECTED, {
      sqlstate: error.code,
    });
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
  return typeof linkCode === "string" ? linkCode : null;
}
