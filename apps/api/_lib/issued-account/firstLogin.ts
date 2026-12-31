// 발급 계정의 첫 비밀번호. 로그인과 같은 잠금 안에서 임시 비밀번호를 다시 견주고,
// DB 에서 자리를 먼저 잡은 요청만 Auth 비밀번호를 바꾼다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { FIRST_LOGIN_ERROR } from "@winning/shared/auth/first-login.js";
import {
  type LoginFailure,
  type LoginInput,
  type LoginResult,
  normalizeIdentifier,
  openAttempt,
  RETRY_FAILURE,
  TEMP_PASSWORD_EXPIRED_FAILURE,
} from "#api/_lib/auth/login.js";
import {
  checkNewPassword,
  PASSWORD_RULE_MESSAGES,
} from "#api/_lib/console/teacherAccounts.js";
import { checkTempPassword } from "#api/_lib/issued-account/tempPassword.js";

export interface FirstLoginInput extends Omit<LoginInput, "password"> {
  tempPassword: string;
  password: string;
}

// Auth(bcrypt)가 받는 상한. 글자 수가 아니라 바이트 수다.
const MAX_PASSWORD_BYTES = 72;

function refused(status: number, code: string, message: string): LoginFailure {
  return { ok: false, status, code, message };
}

function ruleViolation(
  password: string,
  tempPassword: string,
): LoginFailure | null {
  const violation =
    Buffer.byteLength(password) > MAX_PASSWORD_BYTES
      ? "PASSWORD_TOO_LONG"
      : checkNewPassword(password);
  if (violation) {
    return refused(400, violation, PASSWORD_RULE_MESSAGES[violation]);
  }
  if (password === tempPassword) {
    return refused(
      400,
      FIRST_LOGIN_ERROR.PASSWORD_SAME_AS_TEMP,
      "임시 비밀번호와 다른 비밀번호를 입력해 주세요.",
    );
  }
  return null;
}

export async function firstLogin(
  admin: SupabaseClient,
  input: FirstLoginInput,
): Promise<LoginResult> {
  const identifier = normalizeIdentifier(input.identifier);
  const attempt = await openAttempt(admin, identifier, input.ip);
  if (!attempt.ok) return attempt;

  const temp = await checkTempPassword(admin, identifier, input.tempPassword, {
    alwaysCompare: true,
  });
  if (temp.outcome === "none") return attempt.fail();
  // 여기부터는 틀린 추측이 아니므로 센 것을 먼저 취소한다.
  await attempt.cancel();
  if (temp.outcome === "failed") return RETRY_FAILURE;
  if (temp.outcome === "expired") return TEMP_PASSWORD_EXPIRED_FAILURE;

  const violation = ruleViolation(input.password, input.tempPassword);
  if (violation) return violation;

  const { profileId, hash } = temp;
  await admin.rpc("fn_first_password_claim", {
    p_profile_id: profileId,
    p_temp_hash: hash,
  });
  await admin.auth.admin.updateUserById(profileId, {
    password: input.password,
  });
  const signed = await input.signIn(attempt.email ?? "", input.password);
  const { user, session } = signed.data;
  return {
    ok: true,
    userId: user?.id ?? profileId,
    session: {
      access_token: session?.access_token ?? "",
      refresh_token: session?.refresh_token ?? "",
      expires_at: session?.expires_at ?? 0,
    },
    mustChangePassword: false,
    isTeacher: false,
  };
}
