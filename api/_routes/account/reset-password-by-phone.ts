// POST /api/reset-password-by-phone  { phone, accountId?, password }
//
// "비밀번호 찾기"의 휴대폰 인증 경로, QA 시트 147, 209행(2026-08-21 지시,
// 2026-09-02 재확인). 이메일 링크 재설정(FindPassword.tsx, 그다음 Supabase
// resetPasswordForEmail)과 별개로, 휴대폰 인증만으로 회원이 정한 새
// 비밀번호로 바꾼다.
//
// 인증 필수(로그인 아님, 휴대폰 인증), find-account-by-phone.ts와 동일 골격
//   프론트가 /api/send-phone-code(purpose:'reset_password'), 그다음
//   /api/verify-phone-code로 번호 소유를 이미 증명한 뒤에만 이 라우트를
//   호출한다. 여기서 phone_verifications.verified_at을 다시 확인하고,
//   처리 직후 consumed_at을 찍어 같은 인증으로 재설정을 반복하지 못하게
//   한다. 그렇지 않으면 재인증 없이 비밀번호를 계속 바꿀 수 있다.
//
// 새 비밀번호(2026-11-09 스쿨멘토 사 #96, 위닝에듀도 같은 경로): 임시비밀번호를 만들지도 돌려주지도
// 않는다. 본문의 password(학생 비밀번호 규칙)를 DB 를 읽기 전에 검증하고, 인증 선점 뒤 그 값으로
// 비밀번호를 바꾼 다음 모든 세션을 끊고 로그인 잠금을 푼다.
//
// 계정 존재 여부를 노출하지 않는 원칙과의 관계
//   find-account-by-phone.ts와 같은 이유로 예외다, OTP로 번호 소유를
//   이미 증명했으므로 "이 번호로 가입한 계정이 없다"는 응답이 안전하다.
//
// 계정 확인(2026-12-15), 번호에 걸린 계정이 1개여도 accountId 없이는 바꾸지 않고 같은 409 로 보여 준다.
//
// 계정 고르기(2026-11-06, 스쿨멘토), 소속이 다르면 같은 번호로 계정을 따로 만들 수
// 있어서(결정 r8) "가장 먼저 가입한 계정" 규칙이 맞지 않는다.
// accountId가 없으면
// 409 { code:'choose_account', accounts:[{ accountId, maskedId, tenantName }] }를 주고
// (maskedId는 가린 이메일, 선생님만 가린 로그인 아이디)
// 인증은 소비하지 않는다. accountId는 이 번호의 매치 목록 안에 있어야 한다(아니면 400,
// 남의 계정 비밀번호를 id만 알아서 바꾸지 못하게).
//
// 관리자 계정(2026-12-15), 휴대폰 경로로는 바꾸지 않는다. 번호를 관리자도 쓰면 adminAccount 만 실어
// 이메일 링크 재설정을 안내한다.
//
// guardian_phone 경로(2026-09-03)
//   ① profiles.phone 매치를 먼저 본다(기존 동작), 있으면 그 결과만 쓴다.
//   ② phone 매치가 없으면 guardian_phone 매치를 본다(학생이 본인 명의
//   휴대폰이 없어 학부모 번호로 가입한 경우). 이때는 "가장 오래된 것 하나"를
//   임의로 골라 비밀번호를 바꾸지 않는다, 형제자매가 같은 학부모 번호로
//   가입해 있을 수 있는데, 그중 한 명이 다른 형제의 비밀번호를 자기 명의
//   인증만으로 바꿀 수 있게 되면 계정 탈취가 된다. guardian_phone 매치가
//   정확히 1건일 때만 진행하고, 2건 이상이면 발급 없이 409로 이메일 재설정을
//   안내한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import { createLoginAuthClient } from "#api/_lib/auth/login.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  getClientIp,
  isValidMobile,
  normalizePhone,
} from "#api/_lib/phoneCode.js";
import {
  isPwnedAuthError,
  PWNED_PASSWORD_MESSAGE,
} from "#api/_lib/pwnedPassword.js";
import { isValidPassword } from "#api/_lib/signup/schoolStudent.js";
import {
  RESET_PASSWORD_ERROR,
  resetPasswordByPhoneBody,
  type resetPasswordResponseSchema,
} from "#shared/account/reset-password-by-phone.js";

type Response = z.output<typeof resetPasswordResponseSchema>;

interface MatchedAccount {
  id: string;
  email: string;
}

interface ChooseCandidate extends MatchedAccount {
  username: string | null;
  memberType: string | null;
  tenantName: string | null;
}

interface ProfileMatch {
  id: string;
  email: string | null;
  username: string | null;
  member_type: string | null;
  role: string | null;
  tenants: { name: string } | null;
}

export type ResetTarget =
  | { kind: "none" }
  | { kind: "multiple"; accounts: MatchedAccount[] }
  | {
      kind: "single";
      account: MatchedAccount;
      via: "phone" | "guardian_phone";
    };

// verify-phone-code가 verified_at을 찍은 뒤 이 창 안에서만 재설정을 허용한다.
// find-account-by-phone.ts와 동일 값, 동일 이유(인증 화면과 결과 화면 사이의
// 자연스러운 지연은 허용하되, 인증을 무한정 들고 있다가 한참 뒤에 쓰는 것은
// 막는다).
const VERIFICATION_WINDOW_MS = 10 * 60 * 1000; // 10분

/**
 * 010-1234-5678 형태로 되돌린다. profiles.phone은 입력값을 그대로 저장해서
 * (complete_signup_profile) 하이픈이 섞인 행이 있다, send-phone-code.ts,
 * find-account-by-phone.ts의 동명 헬퍼와 동일한 이유로 두 표기를 모두 대조한다.
 */
function toHyphenated(digits: string) {
  if (digits.length === 11)
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (digits.length === 10)
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return digits;
}

/** ab****@gm***.com 형태로 가린다. find-account-by-phone.ts의 동명 헬퍼와 동일. */
function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "****";

  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const domainName = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";

  const maskedLocal =
    local.length <= 2 ? `${local.slice(0, 1)}*` : `${local.slice(0, 2)}****`;
  const maskedDomain =
    domainName.length <= 2
      ? `${domainName.slice(0, 1)}*`
      : `${domainName.slice(0, 2)}***`;

  return `${maskedLocal}@${maskedDomain}${tld}`;
}

/**
 * 이 번호를 guardian_phone으로 등록한 계정을 전부 찾는다(2026-09-03).
 * 학생이 본인 명의 휴대폰이 없어 학부모 번호로 가입한 경우를 위한 경로다.
 * 형제자매가 같은 학부모 번호로 각자 가입해 있을 수 있어 "가장 오래된 것"을
 * 임의로 고르지 않고 전부 반환한다, 정확히 1건일 때만 핸들러가 진행한다.
 */
async function findAccountsByGuardianPhone(
  supabase: SupabaseClient,
  phone: string,
): Promise<ChooseCandidate[]> {
  const { data, error } = await supabase
    .from("profiles")
    .select(CANDIDATE_COLUMNS)
    .or(`guardian_phone.eq.${phone},guardian_phone.eq.${toHyphenated(phone)}`)
    .returns<ProfileMatch[]>();

  if (error) throw error;
  return (await toCandidates(supabase, data ?? [])).candidates;
}

/** 이 번호(profiles.phone)로 가입이 끝난 계정 전부. 계정 고르기용이라 아이디와 소속도 함께 읽는다. */
async function findAllAccountsByPhone(
  supabase: SupabaseClient,
  phone: string,
): Promise<{ candidates: ChooseCandidate[]; hasAdmin: boolean }> {
  const { data, error } = await supabase
    .from("profiles")
    .select(CANDIDATE_COLUMNS)
    .or(`phone.eq.${phone},phone.eq.${toHyphenated(phone)}`)
    .order("created_at", { ascending: true })
    .returns<ProfileMatch[]>();

  if (error) throw error;
  return toCandidates(supabase, data ?? []);
}

const CANDIDATE_COLUMNS =
  "id, email, username, member_type, role, tenants!profiles_tenant_id_fkey(name)";

/**
 * 조회한 프로필에서 휴대폰 경로로 바꿀 수 있는 계정만 남긴다. 관리자(profiles.role 이 admin 이거나 admin_members 에
 * 있는 직원, 상태 무관)는 member_type 이 있어도 뺀다. member_type 이 없는 계정은 가입이 끝나지 않아 뺀다.
 */
async function toCandidates(
  supabase: SupabaseClient,
  rows: ProfileMatch[],
): Promise<{ candidates: ChooseCandidate[]; hasAdmin: boolean }> {
  if (rows.length === 0) return { candidates: [], hasAdmin: false };

  const { data: staff, error } = await supabase
    .from("admin_members")
    .select("profile_id")
    .in(
      "profile_id",
      rows.map((row) => row.id),
    );
  if (error) throw error;

  const staffIds = new Set((staff ?? []).map((row) => row.profile_id));
  const isAdmin = (row: ProfileMatch) =>
    row.role === "admin" || staffIds.has(row.id);

  return {
    candidates: rows
      .filter((row) => !isAdmin(row) && row.member_type && row.email)
      .map((row) => ({
        id: row.id,
        email: row.email as string,
        username: row.username,
        memberType: row.member_type,
        tenantName: row.tenants?.name ?? null,
      })),
    hasAdmin: rows.some(isAdmin),
  };
}

/** 앞 3글자만 남기고 나머지를 *로 가린다(find-account-by-phone.ts의 동명 헬퍼와 동일, 결정 80). */
function maskUsername(username: string): string {
  return username.slice(0, 3) + "*".repeat(Math.max(username.length - 3, 0));
}

/**
 * phone/guardian_phone 두 조회 결과를 보고 이 요청을 어떻게 처리할지 정한다.
 * I/O가 없는 순수 함수라 로컬에서 바로 검증할 수 있다(이 파일의 다른 헬퍼와
 * 동일 방침, 상단 주석 참고).
 *
 * phone 매치가 있으면 그것으로 확정한다(guardian_phone은 보지도 않는다).
 * phone 매치가 없고 guardian_phone 매치가 2건 이상이면 "multiple",
 * 형제자매가 같은 학부모 번호로 가입해 있을 수 있어 임의로 하나를 고르면
 * 계정 탈취가 된다.
 */
export function resolveResetTarget(
  phoneAccount: MatchedAccount | null,
  guardianAccounts: MatchedAccount[],
): ResetTarget {
  if (phoneAccount)
    return { kind: "single", account: phoneAccount, via: "phone" };
  if (guardianAccounts.length > 1)
    return { kind: "multiple", accounts: guardianAccounts };
  if (guardianAccounts.length === 1)
    return {
      kind: "single",
      account: guardianAccounts[0]!,
      via: "guardian_phone",
    };
  return { kind: "none" };
}

const guard = publicRoute({
  unhandledMessage: "비밀번호 재설정 중 오류가 발생했습니다.",
  logLabel: "reset-password-by-phone",
  headers: { "Cache-Control": "no-store" },
});

export const resetPasswordByPhone = publicFactory
  .createApp()
  .post("/", guard, validate("json", resetPasswordByPhoneBody), async (c) => {
    const body = c.req.valid("json");
    const phone = normalizePhone(body.phone);

    if (!isValidMobile(phone)) {
      throw new ProblemError(
        400,
        "휴대폰 번호 형식이 올바르지 않습니다.",
        RESET_PASSWORD_ERROR.INVALID_PHONE,
      );
    }

    // 회원이 정한 새 비밀번호를 받는다. DB 를 읽기 전에 검증한다.
    const newPassword = body.password;
    if (newPassword === undefined || !isValidPassword(newPassword)) {
      throw new ProblemError(
        400,
        "영문, 숫자, 특수문자를 모두 포함해 6자 이상 입력해 주세요.",
        RESET_PASSWORD_ERROR.INVALID_PASSWORD,
      );
    }

    const supabase = c.var.supabaseAdmin();

    // 이 번호로 최근에 통과한 reset_password 목적의 인증이 남아 있는지 본다.
    // find-account-by-phone.ts와 동일 판정(consumed_at이 이미 찍혀 있으면
    // 그 인증은 다른 요청에 이미 쓰인 것).
    const { data: verification, error: verificationError } = await supabase
      .from("phone_verifications")
      .select("id, verified_at")
      .eq("phone", phone)
      .eq("purpose", "reset_password")
      .is("consumed_at", null)
      .not("verified_at", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (verificationError) throw verificationError;

    const verifiedAtMs = verification?.verified_at
      ? new Date(verification.verified_at).getTime()
      : 0;

    if (!verification || Date.now() - verifiedAtMs > VERIFICATION_WINDOW_MS) {
      throw new ProblemError(
        401,
        "휴대폰 인증을 먼저 완료해 주세요.",
        RESET_PASSWORD_ERROR.PHONE_NOT_VERIFIED,
      );
    }

    // 소비(consumed_at)는 재설정을 시도하기 직전에(아래 선점) 찍는다, guardian_phone 다중 매치로 409를 돌려줄 때도 이
    // 인증을 태워버리면 사용자가 이메일 재설정으로 안내받은 뒤에도 다시
    // SMS 인증부터 반복해야 한다. 계정을 찾지 못했을 때(found:false)도
    // 마찬가지로 소비하지 않는다, 재설정이 실제로 일어나지 않았다.
    const accountId = body.accountId ?? null;
    const { candidates, hasAdmin } = await findAllAccountsByPhone(
      supabase,
      phone,
    );
    const adminNotice = hasAdmin ? { adminAccount: true } : {};

    const guardianAccounts = candidates.length
      ? []
      : await findAccountsByGuardianPhone(supabase, phone);
    // 화면에 보여 주고 확인받는 계정 목록. 번호 매치가 없을 때만 학부모 번호 매치를 쓴다.
    const matches = candidates.length ? candidates : guardianAccounts;
    if (accountId && !matches.some((candidate) => candidate.id === accountId)) {
      throw new ProblemError(
        400,
        "선택한 계정을 찾을 수 없습니다.",
        RESET_PASSWORD_ERROR.ACCOUNT_NOT_FOUND,
      );
    }

    const phoneAccount =
      candidates.find((candidate) => candidate.id === accountId) ??
      candidates[0] ??
      null;
    const target = resolveResetTarget(phoneAccount, guardianAccounts);

    if (target.kind === "multiple") {
      throw new ProblemError(
        409,
        "학부모 번호로 여러 계정이 등록돼 있습니다. 이메일로 비밀번호를 재설정해 주세요.",
        RESET_PASSWORD_ERROR.MULTIPLE_ACCOUNTS,
        {
          masked_emails: target.accounts.map((m) => maskEmail(m.email)),
          ...adminNotice,
        },
      );
    }

    if (target.kind === "none") {
      return c.json({
        found: false,
        detail: "해당 번호로 등록된 계정이 없습니다.",
        ...adminNotice,
      } satisfies Response);
    }

    // 계정이 1개여도 어느 계정인지 보여 주고 확인받는다(2026-12-15). 인증은 소비하지 않는다.
    if (!accountId) {
      throw new ProblemError(
        409,
        "비밀번호를 바꿀 계정을 확인해 주세요.",
        RESET_PASSWORD_ERROR.CHOOSE_ACCOUNT,
        {
          accounts: matches.map((candidate) => ({
            accountId: candidate.id,
            maskedId:
              candidate.memberType === "teacher" && candidate.username
                ? maskUsername(candidate.username)
                : maskEmail(candidate.email),
            tenantName: candidate.tenantName,
          })),
          ...adminNotice,
        },
      );
    }

    const { account, via } = target;

    // 인증을 조건부 UPDATE 한 번으로 선점한다(consumed_at 이 null 인 행만). 동시에 들어온
    // 요청 중 하나만 통과하고, 못 얻으면 이미 다른 요청이 쓴 인증이다.
    const { data: claimed, error: claimError } = await supabase
      .from("phone_verifications")
      .update({ consumed_at: new Date().toISOString() })
      .eq("id", verification.id)
      .is("consumed_at", null)
      .select("id");

    if (claimError) throw claimError;

    if (!claimed || claimed.length === 0) {
      throw new ProblemError(
        401,
        "휴대폰 인증을 먼저 완료해 주세요.",
        RESET_PASSWORD_ERROR.PHONE_NOT_VERIFIED,
      );
    }

    const { error: updateError } = await supabase.auth.admin.updateUserById(
      account.id,
      { password: newPassword },
    );

    if (updateError) {
      console.error(
        "[reset-password-by-phone] 비밀번호 갱신 실패:",
        updateError,
      );
      // 재설정이 일어나지 않았으니 선점한 인증을 되돌려 다시 시도할 수 있게 한다.
      const { error: releaseError } = await supabase
        .from("phone_verifications")
        .update({ consumed_at: null })
        .eq("id", verification.id);
      if (releaseError) {
        console.error(
          "[reset-password-by-phone] phone_verifications 선점 해제 실패:",
          releaseError,
        );
      }
      // 정한 비밀번호가 유출 목록에 있으면 다른 비밀번호를 고르게 한다(인증은 위에서 풀었다).
      if (isPwnedAuthError(updateError)) {
        throw new ProblemError(
          400,
          PWNED_PASSWORD_MESSAGE,
          RESET_PASSWORD_ERROR.PASSWORD_PWNED,
        );
      }
      throw new ProblemError(
        500,
        "비밀번호 재설정에 실패했습니다. 다시 시도해 주세요.",
        RESET_PASSWORD_ERROR.UPDATE_FAILED,
      );
    }

    // 로그인과 같은 주소다. attemptLogin 이 fn_login_resolve_email 로 profiles.email 을 읽어 소문자와 공백 제거로 다룬다.
    const authEmail = account.email.trim().toLowerCase();

    // 이전 기기 세션을 모두 끝낸다(auth/teacher-reset-password.ts 와 같은 방식). 새 비밀번호로 만든 확인용 세션도
    // 함께 끝내므로 응답에 세션을 싣지 않는다. 실패해도 비밀번호는 이미 바뀌었으니 되돌리지 않고 인증 선점도
    // 풀지 않는다(같은 요청을 다시 보내도 소용없다).
    const { data: signed, error: signInError } = await createLoginAuthClient(
      getClientIp({ headers: nodeHeaders(c) }),
    ).auth.signInWithPassword({ email: authEmail, password: newPassword });
    let revoked = false;
    if (!signInError && signed?.session) {
      const { error: signOutError } = await supabase.auth.admin.signOut(
        signed.session.access_token,
        "global",
      );
      revoked = !signOutError;
    }
    if (!revoked) {
      console.error("[reset-password-by-phone] 세션 정리 실패");
      console.info("[reset-password-by-phone] reset", {
        profileId: account.id,
        via,
        outcome: "revoke_failed",
      });
      throw new ProblemError(
        500,
        "비밀번호는 바뀌었어요. 다른 기기의 로그인은 끊지 못했으니 새 비밀번호로 로그인한 뒤 마이페이지에서 비밀번호를 한 번 더 바꿔 주세요.",
        RESET_PASSWORD_ERROR.REVOKE_FAILED,
      );
    }

    // 로그인 잠금 행은 auth.users 비밀번호 변경 트리거(login_attempts_clear_on_password_change)가 지운다.

    console.info("[reset-password-by-phone] reset", {
      profileId: account.id,
      via,
      outcome: "ok",
    });

    return c.json({
      found: true,
      masked_email: maskEmail(account.email),
      via,
    } satisfies Response);
  })
  .all("/", methodNotAllowed("POST"));
