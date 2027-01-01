// 발급 계정의 첫 비밀번호. 로그인과 같은 잠금 안에서 임시 비밀번호를 다시 견주고,
// DB 에서 자리를 먼저 잡은 요청만 Auth 비밀번호를 바꾼다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { FIRST_LOGIN_ERROR } from "@winning/shared/auth/first-login.js";
import {
  type LoginFailure,
  type LoginInput,
  type LoginResult,
  type LoginSuccess,
  normalizeIdentifier,
  openAttempt,
  RETRY_FAILURE,
  TEMP_PASSWORD_EXPIRED_FAILURE,
} from "#api/_lib/auth/login.js";
import {
  checkNewPassword,
  PASSWORD_RULE_MESSAGES,
} from "#api/_lib/console/teacherAccounts.js";
import { randomAuthPassword } from "#api/_lib/issued-account/credentials.js";
import { checkTempPassword } from "#api/_lib/issued-account/tempPassword.js";
import {
  isPwnedAuthError,
  PASSWORD_PWNED_CODE,
  PWNED_PASSWORD_MESSAGE,
} from "#api/_lib/pwnedPassword.js";

export interface FirstLoginInput extends Omit<LoginInput, "password"> {
  tempPassword: string;
  password: string;
}

// Auth(bcrypt)가 받는 상한. 글자 수가 아니라 바이트 수다.
const MAX_PASSWORD_BYTES = 72;

function refused(status: number, code: string, message: string): LoginFailure {
  return { ok: false, status, code, message };
}

const FIRST_LOGIN_RETRY = refused(
  409,
  FIRST_LOGIN_ERROR.FIRST_LOGIN_RETRY,
  "다시 로그인해 주세요.",
);
const PASSWORD_SET_SIGN_IN = refused(
  409,
  FIRST_LOGIN_ERROR.PASSWORD_SET_SIGN_IN,
  "비밀번호를 정했어요. 새 비밀번호로 로그인해 주세요.",
);
const REISSUE_NEEDED = refused(
  409,
  FIRST_LOGIN_ERROR.REISSUE_NEEDED,
  "위닝에듀에 임시 비밀번호를 다시 요청해 주세요.",
);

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

  return setPassword(admin, temp, attempt.email ?? "", input);
}

/** Auth 가 거절을 분명히 답했다. 시간 초과(408), 5xx, 상태 없음은 바뀌었는지 알 수 없다. */
function isClearRefusal(error: unknown): boolean {
  const status = (error as { status?: unknown }).status;
  return (
    typeof status === "number" &&
    status >= 400 &&
    status < 500 &&
    status !== 408
  );
}

/** null 이면 바뀌었다. 예외도 오류 값으로 돌려준다. */
async function changeAuthPassword(
  admin: SupabaseClient,
  profileId: string,
  password: string,
): Promise<object | null> {
  try {
    const { error } = await admin.auth.admin.updateUserById(profileId, {
      password,
    });
    return error;
  } catch {
    return {};
  }
}

async function signInResult(
  input: FirstLoginInput,
  email: string,
): Promise<LoginSuccess | null> {
  try {
    const { data, error } = await input.signIn(email, input.password);
    if (error || !data.user || !data.session) return null;
    return {
      ok: true,
      userId: data.user.id,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at ?? 0,
      },
      mustChangePassword: false,
      isTeacher: false,
    };
  } catch {
    return null;
  }
}

// 자리를 잡은 뒤에 다시 발급이 끼었으면 해시가 다시 차 있거나, 주인이 이미 새 비밀번호를 정해 해시는
// 비고 기한만 달라져 있다. 그때 이 비밀번호가 살아남지 않게 아무도 모르는 값으로 덮는다. 다시 읽지 못해도 확인할 수 없으므로 같은 처리를 한다.
async function voidIfReissued(
  admin: SupabaseClient,
  profileId: string,
  expiresAt: string,
): Promise<LoginFailure | null> {
  const { data, error } = await admin
    .from("issued_accounts")
    .select("temp_password_hash, temp_expires_at")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (
    !error &&
    data &&
    !data.temp_password_hash &&
    data.temp_expires_at === expiresAt
  ) {
    return null;
  }

  const failed = await changeAuthPassword(
    admin,
    profileId,
    randomAuthPassword(),
  );
  if (failed) {
    console.error("[auth/first-login] password not voided", { profileId });
    return REISSUE_NEEDED;
  }
  return error ? REISSUE_NEEDED : FIRST_LOGIN_RETRY;
}

// 순서: 자리 잡기 -> Auth 교체 -> 해시 다시 읽기 -> 로그인. Auth 를 먼저 바꾸면 진 요청의 비밀번호가
// 살아남는다. 자리를 잡은 뒤 서버가 멈추면 다시 발급받아야 한다.
async function setPassword(
  admin: SupabaseClient,
  {
    profileId,
    hash,
    expiresAt,
  }: { profileId: string; hash: string; expiresAt: string },
  email: string,
  input: FirstLoginInput,
): Promise<LoginResult> {
  const claimArgs = { p_profile_id: profileId, p_temp_hash: hash };
  const claim = await admin.rpc("fn_first_password_claim", claimArgs);
  // 응답만 잃었을 수도 있지만 되돌리지 않는다. 다른 요청이 잡은 자리를 되살릴 수 있다.
  if (claim.error) return RETRY_FAILURE;
  if (claim.data !== true) return FIRST_LOGIN_RETRY;

  const changeError = await changeAuthPassword(
    admin,
    profileId,
    input.password,
  );
  if (changeError && isClearRefusal(changeError)) {
    const restore = await admin.rpc("fn_first_password_restore", {
      ...claimArgs,
      p_temp_expires_at: expiresAt,
    });
    if (restore.error) {
      console.error("[auth/first-login] temp password not restored", {
        profileId,
        code: restore.error.code,
      });
      return REISSUE_NEEDED;
    }
    return isPwnedAuthError(changeError)
      ? refused(400, PASSWORD_PWNED_CODE, PWNED_PASSWORD_MESSAGE)
      : RETRY_FAILURE;
  }

  // 답이 분명하지 않으면 새 비밀번호로 로그인해 봐서 바뀌었는지 안다. 되살리지는 않는다.
  if (changeError) {
    const signed = await signInResult(input, email);
    if (!signed) {
      console.error("[auth/first-login] password change unknown", {
        profileId,
      });
      return REISSUE_NEEDED;
    }
    return (await voidIfReissued(admin, profileId, expiresAt)) ?? signed;
  }

  return (
    (await voidIfReissued(admin, profileId, expiresAt)) ??
    (await signInResult(input, email)) ??
    PASSWORD_SET_SIGN_IN
  );
}
