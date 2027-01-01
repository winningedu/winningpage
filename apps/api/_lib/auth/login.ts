// 서버 로그인 흐름(식별자 정규화, 실패 잠금, GoTrue 비밀번호 로그인).
//
// 순서: begin(먼저 센다) -> 인증 이메일 결정 -> GoTrue 비밀번호 로그인 -> end.
// 비밀번호나 토큰은 로그에 남기지 않는다.

import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { startEarly } from "@winning/core/concurrency/startEarly.js";
import {
  LOGIN_ERROR,
  MAX_PASSWORD_LENGTH,
} from "@winning/shared/auth/login.js";
import { SYNTHETIC_DOMAIN } from "@winning/shared/auth/synthetic-email.js";
import { checkTempPassword } from "#api/_lib/issued-account/tempPassword.js";
import { getEnv } from "#api/_lib/supabaseAdmin.js";

interface Attempt {
  ok: true;
  /** 로그인에 쓸 Auth 이메일. 모르는 식별자면 null. */
  email: string | null;
  /** 틀린 추측이 아니었다. 이번에 센 것을 취소한다. */
  cancel: () => PromiseLike<unknown>;
  succeed: () => PromiseLike<unknown>;
  /** 실패로 세고 401(잠금이 걸렸으면 429)을 돌려준다. */
  fail: () => Promise<LoginFailure>;
}

export interface LoginFailure {
  ok: false;
  status: number;
  code: string;
  message: string;
  extra?: Record<string, unknown>;
  retryAfterSeconds?: number;
}

export interface LoginSuccess {
  ok: true;
  /** 카카오 연결(link-login)이 로그인한 회원에 연결 행을 넣을 때 쓴다. 응답 본문에는 넣지 않는다. */
  userId: string;
  session: { access_token: string; refresh_token: string; expires_at: number };
  mustChangePassword: boolean;
  isTeacher: boolean;
}

export type LoginResult = LoginSuccess | LoginFailure;

export interface LoginInput {
  identifier: string;
  password: string;
  /** 요청자 IP(getClientIp). 실패는 (계정, IP) 쌍마다 센다. */
  ip: string | null;
  signIn: (
    email: string,
    password: string,
  ) => Promise<{
    data: {
      user: { id: string } | null;
      session: {
        access_token: string;
        refresh_token: string;
        expires_at?: number;
      } | null;
    };
    error: {
      status?: number | undefined;
      code?: string | undefined;
      message?: string | undefined;
    } | null;
  }>;
}

export { MAX_PASSWORD_LENGTH, SYNTHETIC_DOMAIN };

export const MAX_FAILS = 5;

export const INVALID_CODE = "INVALID";

export function invalidMessage(failCount: number): string {
  return `아이디 또는 비밀번호가 올바르지 않습니다. (실패 ${failCount}/${MAX_FAILS}회)`;
}

export const LOCKED_CODE = "LOCKED";

export function lockedMessage(retryAfterSeconds: number): string {
  return `로그인에 ${MAX_FAILS}회 연속 실패하여 10분 동안 로그인할 수 없습니다. 약 ${Math.ceil(retryAfterSeconds / 60)}분 후에 다시 시도해 주세요.`;
}

export const EMAIL_NOT_CONFIRMED_CODE = "EMAIL_NOT_CONFIRMED";
export const EMAIL_NOT_CONFIRMED_MESSAGE =
  "가입이 끝나지 않은 이메일입니다. 회원가입을 다시 진행해 주세요.";

export const FIRST_LOGIN_REQUIRED_MESSAGE = "새 비밀번호를 정해 주세요.";

export const TEMP_PASSWORD_EXPIRED_MESSAGE =
  "임시 비밀번호가 만료되었어요. 위닝에듀에 다시 요청해 주세요.";

export const RETRY_CODE = "RETRY";
export const RETRY_MESSAGE = "잠시 후 다시 시도해 주세요.";

export const RETRY_FAILURE = {
  ok: false,
  status: 503,
  code: RETRY_CODE,
  message: RETRY_MESSAGE,
} as const;

export const TEMP_PASSWORD_EXPIRED_FAILURE = {
  ok: false,
  status: 403,
  code: LOGIN_ERROR.TEMP_PASSWORD_EXPIRED,
  message: TEMP_PASSWORD_EXPIRED_MESSAGE,
} as const;

// 인증 서버 쪽 사정(429, 5xx, 네트워크)이면 비밀번호가 틀린 것이 아니다.
function isServerSideError(error: { status?: number | undefined }): boolean {
  const status = error.status;
  return !status || status === 429 || status >= 500;
}

/** GoTrue 비밀번호 로그인용 서버 클라이언트. 요청자 IP 를 Sb-Forwarded-For 로 넘겨 인증 서버의 IP 제한이 사용자별로 걸리게 한다. */
export function createLoginAuthClient(ip: string | null | undefined) {
  return createClient(
    getEnv("WINNING_SUPABASE_URL", "SUPABASE_URL", "VITE_SUPABASE_URL"),
    getEnv("SUPABASE_SECRET_KEY"),
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: ip ? { "Sb-Forwarded-For": ip } : {} },
    },
  );
}

export function normalizeIdentifier(identifier: string): string {
  return identifier.trim().toLowerCase();
}

// bytea 는 PostgREST 에 \x 접두 hex 문자열로 보낸다.
export function hashParam(normalized: string): string {
  return `\\x${createHash("sha256").update(normalized).digest("hex")}`;
}

// (계정, IP) 쌍의 잠금 열쇠: sha256(0xff || sha256(계정 열쇠) || IP). 0xff 는 UTF-8 에 없는 바이트라
// 어떤 식별자를 넣어도 쌍 열쇠가 다른 계정의 열쇠와 겹치지 않는다.
export function pairHashParam(accountKey: string, ip: string | null): string {
  const account = createHash("sha256").update(accountKey).digest();
  const pair = createHash("sha256")
    .update(
      Buffer.concat([Buffer.from([0xff]), account, Buffer.from(ip ?? "")]),
    )
    .digest("hex");
  return `\\x${pair}`;
}

// 존재하지 않는 계정을 흉내 내는 고정 주소. 모르는 식별자에도 GoTrue 를 한 번 불러 응답 시간을 맞춘다.
// 로그인 아이디는 기관 코드 8자 + 무작위 6자라 이 주소와 겹칠 수 없다. 결과는 성공이어도 쓰지 않는다.
export const DECOY_EMAIL = `login-decoy-00000000@${SYNTHETIC_DOMAIN}`;

// 인증에 쓸 이메일을 정한다. null 이면 모르는 식별자(고정된 없는 주소로 묻는다).
// P1/P2: 합성 이메일은 입력으로 받지 않고, @ 없는 식별자는 fn_login_resolve_email(lower(btrim(username)),
// profiles_username_unique_idx)로 찾는다.
async function resolveAuthEmail(
  admin: SupabaseClient,
  identifier: string,
): Promise<{ email: string | null; failed: boolean }> {
  if (identifier.includes("@")) {
    return {
      email: identifier.endsWith(`@${SYNTHETIC_DOMAIN}`) ? null : identifier,
      failed: false,
    };
  }

  const { data, error } = await admin.rpc("fn_login_resolve_email", {
    p_username: identifier,
  });
  if (error) return { email: null, failed: true };
  return {
    email: typeof data === "string" && data ? data : null,
    failed: false,
  };
}

/** 비밀번호를 견주기 전에 계정을 정하고 시도를 먼저 센다. 로그인과 처음 로그인이 같은 잠금을 쓴다. */
export async function openAttempt(
  admin: SupabaseClient,
  identifier: string,
  ip: string | null,
): Promise<Attempt | LoginFailure> {
  // 먼저 계정을 정한다. 잠금 열쇠는 계정의 인증 이메일이다. 아이디와 이메일 두 가지로 입력해도 같은 열쇠를 쓰므로
  // 추측 횟수가 두 배가 되지 않는다. 계정을 모르는 식별자는 이메일과 겹치지 않는 열쇠를 쓴다(응답은 아는 계정과 같다).
  // 겹치면 아이디에 이어 그 합성 주소를 보낸 실패 횟수가 아는 아이디에서만 늘어, 아이디가 있는지 드러난다.
  // 실패는 (계정, IP) 쌍마다 5회, 계정 전체 50회로 센다. 남이 다른 IP 에서 틀려도 주인의 IP 는 잠기지 않는다.
  const resolved = await resolveAuthEmail(admin, identifier);
  if (resolved.failed) return RETRY_FAILURE;
  const email = resolved.email;
  const accountKey = email ?? `unknown:${identifier}`;
  const hashes = {
    p_account_hash: hashParam(accountKey),
    p_pair_hash: pairHashParam(accountKey, ip),
  };

  const { data, error: beginError } = await admin.rpc(
    "fn_login_lock_begin",
    hashes,
  );
  const begin = (
    data as
      | {
          outcome: string;
          attempt_no: number;
          account_attempt_no: number;
          retry_after_s: number;
        }[]
      | null
  )?.[0];
  if (beginError || !begin) return RETRY_FAILURE;

  const locked = (): LoginFailure => ({
    ok: false,
    status: 429,
    code: LOCKED_CODE,
    message: lockedMessage(begin.retry_after_s),
    retryAfterSeconds: begin.retry_after_s,
  });
  if (begin.outcome === "locked") return locked();

  // error 는 begin 이 돌려준 번호로 이번 시도를 취소한다.
  const end = (p_outcome: "success" | "invalid" | "error") =>
    admin.rpc("fn_login_lock_end", {
      ...hashes,
      p_outcome,
      ...(p_outcome === "error" && {
        p_attempt_no: begin.attempt_no,
        p_account_attempt_no: begin.account_attempt_no,
      }),
    });

  return {
    ok: true,
    email,
    cancel: () => end("error"),
    succeed: () => end("success"),
    fail: async () => {
      await end("invalid");
      // 쌍 5번째나 계정 50번째 실패는 begin 이 이미 10분 잠금을 걸었다(retry_after_s > 0). 어느 쪽인지는 알리지 않는다.
      if (begin.retry_after_s > 0) return locked();
      return {
        ok: false,
        status: 401,
        code: INVALID_CODE,
        message: invalidMessage(begin.attempt_no),
        extra: { failCount: begin.attempt_no },
      };
    },
  };
}

export async function attemptLogin(
  admin: SupabaseClient,
  input: LoginInput,
): Promise<LoginResult> {
  const identifier = normalizeIdentifier(input.identifier);
  const attempt = await openAttempt(admin, identifier, input.ip);
  if (!attempt.ok) return attempt;
  const { email } = attempt;

  let signed: Awaited<ReturnType<LoginInput["signIn"]>>["data"];
  let error: Awaited<ReturnType<LoginInput["signIn"]>>["error"];
  try {
    ({ data: signed, error } = await input.signIn(
      email ?? DECOY_EMAIL,
      input.password,
    ));
    if (email === null && (!error || error.code === "email_not_confirmed")) {
      // 없는 주소는 성공해도, 가입 미완료 응답이 와도 인정하지 않는다.
      signed = { user: null, session: null };
      error = { status: 400 };
    }
  } catch {
    error = {};
    signed = { user: null, session: null };
  }

  if (!error && signed.session && signed.user) {
    // 잠금 해제와 교사 행 읽기는 서로 기다리지 않아 함께 시작한다. 해제는 성공 경로마다 부른다.
    const ended = startEarly(attempt.succeed());
    const teacherRead = startEarly(
      admin
        .from("teachers")
        .select("must_change_password")
        .eq("profile_id", signed.user.id)
        .maybeSingle(),
    );
    await ended;
    const { data: teacher } = await teacherRead;
    return {
      ok: true,
      userId: signed.user.id,
      session: {
        access_token: signed.session.access_token,
        refresh_token: signed.session.refresh_token,
        expires_at: signed.session.expires_at ?? 0,
      },
      mustChangePassword: teacher?.must_change_password ?? false,
      isTeacher: teacher != null,
    };
  }

  // GoTrue 는 비밀번호가 맞을 때만 email_not_confirmed 를 준다. 틀린 비밀번호가 아니므로 실패로 세지 않는다.
  if (error?.code === "email_not_confirmed") {
    await attempt.cancel();
    return {
      ok: false,
      status: 403,
      code: EMAIL_NOT_CONFIRMED_CODE,
      message: EMAIL_NOT_CONFIRMED_MESSAGE,
    };
  }

  if (error && isServerSideError(error)) {
    await attempt.cancel();
    return RETRY_FAILURE;
  }

  // 발급 계정은 새 비밀번호를 정하기 전까지 Auth 에 임시 비밀번호가 없어 늘 여기로 온다.
  const temp = await checkTempPassword(admin, identifier, input.password);
  if (temp.outcome === "failed") {
    await attempt.cancel();
    return RETRY_FAILURE;
  }
  if (temp.outcome === "expired") {
    await attempt.cancel();
    return TEMP_PASSWORD_EXPIRED_FAILURE;
  }
  if (temp.outcome === "match") {
    await attempt.cancel();
    return {
      ok: false,
      status: 403,
      code: LOGIN_ERROR.FIRST_LOGIN_REQUIRED,
      message: FIRST_LOGIN_REQUIRED_MESSAGE,
    };
  }

  return attempt.fail();
}
