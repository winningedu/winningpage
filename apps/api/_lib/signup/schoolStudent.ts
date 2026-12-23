// 스쿨멘토 학생 가입. 비밀번호 규칙과 가입 확정(POST /api/signup/school-student, 카카오 가입 POST /api/auth/kakao/signup 이 함께 쓴다).
// 가입 본문 검증은 packages/shared/signup/school-student.ts 의 zod 스키마가 맡는다. 가입 확정 실패는 기존 라우트와 같은 problem 으로 던진다.

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { normalizeClassName } from "@winning/core/console/className.js";
import { MAX_PASSWORD_LENGTH } from "@winning/shared/auth/login.js";
import { PASSWORD_PATTERN } from "@winning/shared/common/password.js";
import {
  SCHOOL_SIGNUP_ERROR,
  type schoolStudentBody,
  type schoolStudentResponseSchema,
} from "@winning/shared/signup/school-student.js";
import { SIGNUP_ERROR } from "@winning/shared/signup/tenant-lookup.js";
import type { z } from "zod";
import { SYNTHETIC_DOMAIN } from "#api/_lib/auth/login.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { sendAndLog } from "#api/_lib/messaging/alimtalkSend.js";
import { mapSignupRpcError } from "#api/_lib/signup/errors.js";
import { lookupSignupTenant } from "#api/_lib/signup/tenant.js";

// 위닝 학생 가입 폼(apps/web/src/pages/signup/StudentForm.tsx)과 같은 규칙: 영문, 숫자, 특수문자 포함 6자 이상.
export function isValidPassword(value: string): boolean {
  return value.length <= MAX_PASSWORD_LENGTH && PASSWORD_PATTERN.test(value);
}
const INVALID_MESSAGE = "입력한 내용을 확인해 주세요.";
// 감사용 한 줄 로그. 이름, 이메일, 번호는 적지 않는다(Auth 사용자 id 와 기관 id, 결과 코드만).
function auditLog(fields: Record<string, string | boolean | null>): void {
  console.info(
    `[signup/school-student] ${Object.entries(fields)
      .map(([key, value]) => `${key}=${value ?? "none"}`)
      .join(" ")}`,
  );
}

// 학부모 가입 안내 알림톡(원부 6절, UO_3688). 가입은 이미 확정됐으므로 발송 결과로 응답을 바꾸지 않고 던지지도 않는다
// (교사 계정 안내와 같다). 같은 학생에게 두 번 나가지 않게 학생 id 를 중복 방지 열쇠로 쓴다. 로그에는 이름과 번호를 적지 않는다.
async function sendGuardianNotice(
  db: SupabaseClient,
  userId: string,
  guardianPhone: string,
  studentName: string,
  tenantName: string,
): Promise<void> {
  try {
    const outcome = await sendAndLog({
      supabaseAdmin: db,
      templateKey: "studentSignup",
      phone: guardianPhone,
      profileId: userId,
      variables: { 학생이름: studentName, 학교명: tenantName },
      dedupeKey: `studentSignup:${userId}`,
    });
    if (outcome.status === "failed") {
      console.error(
        `[signup/school-student] guardian notice failed user=${userId}`,
      );
    }
  } catch (error) {
    console.error(
      `[signup/school-student] guardian notice error user=${userId}`,
      (error as Error).name,
    );
  }
}

/** 학생 이메일 검사. 이메일 인증을 마쳤고 교사 합성 이메일(로그인 미끼 DECOY_EMAIL 포함)이 아니어야 한다. */
export function assertStudentEmail(
  authUser: Pick<User, "email" | "email_confirmed_at">,
): void {
  if (!authUser.email_confirmed_at) {
    throw new ProblemError(
      403,
      "이메일 인증을 먼저 완료해 주세요.",
      SCHOOL_SIGNUP_ERROR.EMAIL_NOT_VERIFIED,
    );
  }
  if (authUser.email?.toLowerCase().endsWith(`@${SYNTHETIC_DOMAIN}`)) {
    throw new ProblemError(
      400,
      INVALID_MESSAGE,
      SCHOOL_SIGNUP_ERROR.VALIDATION,
      { field: "email" },
    );
  }
}

/** 가입을 확정하고 연결 코드와 소속 이름을 준다. 이메일 검사와 요청 IP 확인은 부르는 쪽이 먼저 한다. */
export async function signUpSchoolStudent(
  db: SupabaseClient,
  userId: string,
  ip: string,
  input: z.output<typeof schoolStudentBody>,
): Promise<z.output<typeof schoolStudentResponseSchema>> {
  // 클라이언트가 보낸 기관 id 는 받지 않는다. 코드로 다시 찾는다(null 은 기타 소속).
  let tenant: { id: string; name: string; orgType: string } | null = null;
  let className = input.className;
  if (input.tenantCode !== null) {
    const found = await lookupSignupTenant(db, input.tenantCode, ip);
    if (!found.ok) {
      if (found.reason === "rate_limited") {
        throw new ProblemError(
          429,
          "소속코드를 너무 많이 틀렸어요. 잠시 뒤 다시 시도해 주세요.",
          SIGNUP_ERROR.WC068,
        );
      }
      throw new ProblemError(
        404,
        "소속코드를 다시 확인해 주세요.",
        SIGNUP_ERROR.TENANT_NOT_FOUND,
      );
    }
    tenant = found.tenant;
    // 학교와 학원은 반이 필수다(결정 77). 기타 소속은 반과 번호를 받지 않는다.
    if (!input.className) {
      throw new ProblemError(
        400,
        "반을 입력해 주세요.",
        SCHOOL_SIGNUP_ERROR.CLASS_REQUIRED,
        { field: "className" },
      );
    }
    className = normalizeClassName(input.className);
    if (className === "") {
      throw new ProblemError(
        400,
        "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
        SCHOOL_SIGNUP_ERROR.CLASS_INVALID,
        { field: "className" },
      );
    }
  }

  const { data: signup, error: signupError } = await db.rpc(
    "fn_student_signup",
    {
      p_user_id: userId,
      p_username: null,
      p_name: input.name,
      p_email: null,
      p_phone: input.phone,
      p_birth_date: input.birthDate,
      p_gender: input.gender,
      p_tenant_id: tenant?.id ?? null,
      p_grade: input.grade,
      p_group_name: input.groupName,
      p_class_name: className,
      p_number: input.number,
      p_guardian_name: input.guardianName,
      p_guardian_phone: input.guardianPhone,
      p_guardian_relation: input.guardianRelation,
      p_guardian_consent: input.guardianConsent,
      p_identity_request_id: input.identityRequestId,
      p_agree_service: input.agreeService,
      p_agree_privacy: input.agreePrivacy,
      p_agree_marketing: input.agreeMarketing,
      p_agree_privacy_additional: input.agreePrivacyAdditional,
    },
  );
  if (signupError) {
    const failure = mapSignupRpcError(signupError, input.name);
    if (!failure) {
      throw new Error(signupError.message, { cause: signupError });
    }
    auditLog({ outcome: "rejected", code: failure.code, user: userId });
    throw new ProblemError(
      failure.status,
      failure.message,
      failure.code,
      failure.field ? { field: failure.field } : undefined,
    );
  }

  auditLog({
    outcome: "created",
    user: userId,
    tenant: tenant?.id ?? null,
    under14: signup.under14,
  });
  // 소속 이름은 DB 가 확정한 값이다. 기타 소속(소속 없음)은 #{학교명} 을 채울 수 없어 보내지 않는다.
  if (input.guardianPhone && signup.tenant_name) {
    await sendGuardianNotice(
      db,
      userId,
      input.guardianPhone,
      input.name,
      signup.tenant_name,
    );
  }
  return { linkCode: signup.link_code, tenantName: signup.tenant_name };
}
