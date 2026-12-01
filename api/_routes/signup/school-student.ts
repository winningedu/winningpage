// POST /api/signup/school-student
//
// 스쿨멘토 학생 가입 확정. 위닝 배포에서는 404. 요청, 응답 계약은 shared/signup/school-student.ts 다.
//
//   200 { linkCode, tenantName }
//   400 VALIDATION_FAILED(본문 칸, errors[].path 가 칸 이름) / VALIDATION { field }(토큰 이메일, DB 가 가린 칸)
//       / CLASS_REQUIRED / CLASS_INVALID / CLIENT_IP_MISSING / IDENTITY_REQUIRED 등 가입 확정 오류
//   401 UNAUTHENTICATED, 403 EMAIL_NOT_VERIFIED, 404 NOT_FOUND(위닝 배포) / TENANT_NOT_FOUND, 429 WC068
//
// 검사 순서는 사이트 게이트, 이메일 인증, 교사 합성 이메일, 요청 IP, 본문 형식이다(본문 검증 앞의 검사는 gate 미들웨어).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import {
  SCHOOL_SIGNUP_ERROR,
  schoolStudentBody,
  type schoolStudentResponseSchema,
} from "../../../shared/signup/school-student.js";
import { SIGNUP_ERROR } from "../../../shared/signup/tenant-lookup.js";
import { SYNTHETIC_DOMAIN } from "../../_lib/auth/login.js";
import { normalizeClassName } from "../../_lib/console/className.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { sendAndLog } from "../../_lib/messaging/alimtalkSend.js";
import { mapSignupRpcError } from "../../_lib/signup/errors.js";
import {
  assertSchoolmentorSite,
  requireClientIp,
} from "../../_lib/signup/gate.js";
import { lookupSignupTenant } from "../../_lib/signup/tenant.js";

const guard = user({
  unhandledMessage: "가입하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  logLabel: "[signup/school-student]",
  headers: { "Cache-Control": "no-store" },
});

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

// 본문 검증보다 먼저 보는 검사. 이메일은 브라우저가 이미 인증을 마친 Auth 사용자(토큰)에서 읽는다.
const gate = userFactory.createMiddleware(async (c, next) => {
  assertSchoolmentorSite();
  const { user: authUser } = c.var;
  if (!authUser.email_confirmed_at) {
    throw new ProblemError(
      403,
      "이메일 인증을 먼저 완료해 주세요.",
      SCHOOL_SIGNUP_ERROR.EMAIL_NOT_VERIFIED,
    );
  }
  // 교사 합성 이메일(로그인 미끼 DECOY_EMAIL 포함)은 학생 이메일로 받지 않는다.
  if (authUser.email?.toLowerCase().endsWith(`@${SYNTHETIC_DOMAIN}`)) {
    throw new ProblemError(
      400,
      INVALID_MESSAGE,
      SCHOOL_SIGNUP_ERROR.VALIDATION,
      { field: "email" },
    );
  }
  requireClientIp(c);
  await next();
});

export const schoolStudent = userFactory
  .createApp()
  .post("/", guard, gate, validate("json", schoolStudentBody), async (c) => {
    const input = c.req.valid("json");
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;
    const ip = requireClientIp(c);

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
    return c.json({
      linkCode: signup.link_code,
      tenantName: signup.tenant_name,
    } satisfies z.output<typeof schoolStudentResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
