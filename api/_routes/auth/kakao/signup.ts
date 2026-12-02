// POST /api/auth/kakao/signup  { kind: "profile", profile } | { kind: "school-student", student }
// X-Time-Zone 필수. 임시 보관 쿠키(mode signup)의 카카오 이메일, 번호로 한 번에 가입한다(비밀번호 없는 회원).
//
// 순서(K1 명세): 쿠키와 시간대 확인, 이미 가입 확인, 끝나지 않은 이메일 가입 정리(DB 판정이 ok 일 때만 지운다), 카카오 번호의 문자 인증 증명 행,
// Auth 사용자(이메일 확인됨), 연결 행, 자동 생성 비밀번호 비우기, 세션, 기존 가입 확정(위닝 complete_signup_profile, 스쿨멘토 fn_student_signup).
// Auth 사용자를 만든 뒤의 실패는 그 사용자를 지우고(연결 행은 함께 지워진다) 기존 엔드포인트와 같은 오류로 답한다.
// 동의 값은 본문 그대로 기존 가입 RPC 에 넘긴다. 약관 문구, 버전, 동의 항목은 이 파일에 두지 않는다.
//
//   200 { session, linkCode, tenantName }
//   400 VALIDATION_FAILED / TIME_ZONE_REQUIRED / CLIENT_IP_MISSING / SIGNUP_PROFILE_REJECTED { sqlstate } / 학생 가입 확정 오류
//   401 KAKAO_PENDING_MISSING, 404 NOT_FOUND(위닝 배포의 school-student)
//   409 KAKAO_PENDING_MODE_MISMATCH / KAKAO_ALREADY_SIGNED_UP / 학생 가입 확정 오류

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import {
  KAKAO_ERROR,
  KAKAO_PENDING_MODE,
  kakaoSignupBody,
  type kakaoSignupResponseSchema,
} from "../../../../shared/auth/kakao.js";
import { auditKakaoLink } from "../../../_lib/auth/kakao/audit.js";
import {
  clearKakaoCookie,
  readKakaoCookie,
} from "../../../_lib/auth/kakao/cookie.js";
import { checkSignupLeftover } from "../../../_lib/auth/kakao/leftover.js";
import {
  clearGeneratedPassword,
  findUserByKakaoId,
  insertLink,
} from "../../../_lib/auth/kakao/links.js";
import { issueSession } from "../../../_lib/auth/kakao/session.js";
import { publicFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { publicRoute } from "../../../_lib/hono/public.js";
import { validate } from "../../../_lib/hono/validate.js";
import { KAKAO_PROOF_CODE_HASH } from "../../../_lib/phoneCode.js";
import { completeSignupProfile } from "../../../_lib/signup/completeProfile.js";
import {
  assertSchoolmentorSite,
  requireClientIp,
} from "../../../_lib/signup/gate.js";
import {
  assertStudentEmail,
  signUpSchoolStudent,
} from "../../../_lib/signup/schoolStudent.js";
import { TimeZoneRequiredError } from "../../../_lib/timeZone.js";

type SignupBody = z.output<typeof kakaoSignupBody>;
type PendingSignup = NonNullable<ReturnType<typeof readKakaoCookie<"pending">>>;

const LOG_LABEL = "[auth/kakao/signup]";

// 카카오가 준 번호의 문자 인증 증명(code_hash KAKAO_PROOF_CODE_HASH, 발송 한도에 세지 않는다).
// 가입 RPC 는 10분 안에 인증된 미사용 행을 찾으므로 만료도 10분이다.
const PROOF_TTL_MS = 10 * 60 * 1000;

const guard = publicRoute({
  unhandledMessage: "가입하지 못했어요. 잠시 후 다시 시도해 주세요.",
  logLabel: LOG_LABEL,
  headers: { "Cache-Control": "no-store" },
});

function alreadySignedUp(): ProblemError {
  return new ProblemError(
    409,
    "이미 가입된 계정이에요. 카카오 로그인을 다시 해 주세요.",
    KAKAO_ERROR.ALREADY_SIGNED_UP,
  );
}

async function emailSignupState(
  db: SupabaseClient,
  email: string,
): Promise<string> {
  const { data, error } = await db.rpc("check_email_signup_state", {
    p_email: email,
  });
  if (error || typeof data !== "string") {
    throw new Error("check_email_signup_state failed");
  }
  return data;
}

/**
 * 프로필 없이 남은 이메일 가입(인증 전후)의 Auth 사용자를 지운다. 지워도 되는지는 checkSignupLeftover 판정만 따른다.
 * 관리자, 선생님, 가입을 마친 계정이면(refused) 아무것도 지우지 않고 409 다.
 */
async function removeAbandonedSignup(
  db: SupabaseClient,
  email: string,
): Promise<void> {
  const leftover = await checkSignupLeftover(db, email);
  if (leftover.outcome === "refused") throw alreadySignedUp();
  if (leftover.outcome === "none") return;
  // 주문, 쿠폰, 환불 행(RESTRICT)이 있으면 지워지지 않는다. 그때는 가입하지 않고 500 이다.
  const { error: deleteError } = await db.auth.admin.deleteUser(
    leftover.user_id,
  );
  if (deleteError) {
    throw new Error(`abandoned signup delete failed user=${leftover.user_id}`);
  }
  console.info(
    `${LOG_LABEL} abandoned email signup removed user=${leftover.user_id}`,
  );
}

async function insertPhoneProof(
  db: SupabaseClient,
  phone: string,
  purpose: "signup" | "parent_signup",
  ip: string,
): Promise<string> {
  const now = Date.now();
  const { data, error } = await db
    .from("phone_verifications")
    .insert({
      phone,
      purpose,
      code_hash: KAKAO_PROOF_CODE_HASH,
      verified_at: new Date(now).toISOString(),
      expires_at: new Date(now + PROOF_TTL_MS).toISOString(),
      request_ip: ip,
    })
    .select("id")
    .single();
  const id = (data as { id?: unknown } | null)?.id;
  if (error || typeof id !== "string") {
    throw new Error("phone proof insert failed");
  }
  return id;
}

/** 쓰이지 않은 증명 행을 지운다(가입 RPC 가 쓰면 consumed_at 이 찬다). 실패는 로그만 남긴다(10분 뒤 쓸 수 없다). */
async function deleteProof(
  db: SupabaseClient,
  proofId: string | null,
): Promise<void> {
  if (proofId === null) return;
  const { error } = await db
    .from("phone_verifications")
    .delete()
    .eq("id", proofId)
    .is("consumed_at", null);
  if (error) console.error(`${LOG_LABEL} proof cleanup failed id=${proofId}`);
}

async function rollback(
  db: SupabaseClient,
  userId: string,
  proofId: string | null,
): Promise<void> {
  const { error } = await db.auth.admin.deleteUser(userId);
  if (error)
    console.error(`${LOG_LABEL} rollback delete failed user=${userId}`);
  await deleteProof(db, proofId);
}

/** 증명 행부터 가입 확정까지. Auth 사용자를 만든 뒤 실패하면 되돌린다. */
async function createKakaoMember(
  db: SupabaseClient,
  saved: PendingSignup,
  body: SignupBody,
  timeZone: string,
  ip: string,
): Promise<z.output<typeof kakaoSignupResponseSchema>> {
  const name = body.kind === "profile" ? body.profile.name : body.student.name;
  const memberType =
    body.kind === "profile" ? body.profile.memberType : "student";
  // 이 번호는 카카오가 준 것이다. 브라우저가 고르지 않는다.
  const proofId =
    saved.phone === null
      ? null
      : await insertPhoneProof(
          db,
          saved.phone,
          memberType === "parent" ? "parent_signup" : "signup",
          ip,
        );

  const { data: created, error: createError } = await db.auth.admin.createUser({
    email: saved.email,
    email_confirm: true,
    // 이메일 가입(src/lib/signupEmailAuth.ts)과 같은 키. 가입 RPC 가 time_zone 을 profiles 에 저장한다.
    user_metadata: {
      email: saved.email,
      name,
      full_name: name,
      member_type: memberType,
      role: "user",
      time_zone: timeZone,
    },
  });
  if (createError || !created.user) {
    await deleteProof(db, proofId);
    if (createError?.code === "email_exists") throw alreadySignedUp();
    throw new Error("createUser failed", { cause: createError });
  }
  const user = created.user;
  const auditLinked = () =>
    auditKakaoLink({
      event: "link",
      source: "signup",
      userId: user.id,
      kakaoId: saved.kakaoId,
      outcome: "linked",
    });

  try {
    if ((await insertLink(db, user.id, saved.kakaoId)) !== "linked") {
      throw alreadySignedUp();
    }
    // createUser 에 password 가 없어 Auth 가 만든 무작위 비밀번호를 비운다(카카오로만 가입한 회원은 비밀번호가 없다). 실패하면 되돌린다.
    await clearGeneratedPassword(db, user.id);
    const session = await issueSession(db, user.id, ip);
    if (body.kind === "profile") {
      const linkCode = await completeSignupProfile(session.access_token, {
        ...body.profile,
        email: saved.email,
        username: saved.email,
        ...(saved.phone !== null && { phone: saved.phone }),
      });
      console.info(`${LOG_LABEL} created user=${user.id} kind=profile`);
      auditLinked();
      return { session, linkCode, tenantName: null };
    }
    assertStudentEmail(user);
    const student = await signUpSchoolStudent(
      db,
      user.id,
      ip,
      saved.phone === null
        ? body.student
        : { ...body.student, phone: saved.phone },
    );
    auditLinked();
    return { session, ...student };
  } catch (error) {
    await rollback(db, user.id, proofId);
    throw error;
  }
}

export const signup = publicFactory
  .createApp()
  .post("/", guard, validate("json", kakaoSignupBody), async (c) => {
    const body = c.req.valid("json");
    const saved = readKakaoCookie(c, "pending");
    if (!saved) {
      throw new ProblemError(
        401,
        "카카오 정보가 만료되었어요. 카카오 로그인을 다시 해 주세요.",
        KAKAO_ERROR.PENDING_MISSING,
      );
    }
    if (saved.mode !== KAKAO_PENDING_MODE.SIGNUP) {
      throw new ProblemError(
        409,
        "카카오 로그인을 다시 해 주세요.",
        KAKAO_ERROR.PENDING_MODE_MISMATCH,
      );
    }
    const timeZone = c.var.timeZone;
    if (!timeZone) throw new TimeZoneRequiredError();
    if (body.kind === "school-student") assertSchoolmentorSite();
    const ip = requireClientIp(c);
    const db = c.var.supabaseAdmin();

    if ((await findUserByKakaoId(db, saved.kakaoId)) !== null) {
      throw alreadySignedUp();
    }
    const state = await emailSignupState(db, saved.email);
    if (state === "taken") throw alreadySignedUp();
    if (state !== "available") await removeAbandonedSignup(db, saved.email);

    const result = await createKakaoMember(db, saved, body, timeZone, ip);
    clearKakaoCookie(c, "pending");
    return c.json(result);
  })
  .all("/", methodNotAllowed("POST"));
