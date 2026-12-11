// 카카오 REST 호출: 인가 주소, 토큰 교환, 사용자 정보, 관리자 키 연결 끊기. 모든 호출에 시간 제한을 둔다.
// 문서: developers.kakao.com/docs/ko/kakaologin/rest-api (2026-12-02 확인). Client Secret 이 켜져 있어 토큰 교환에 싣는다.
// 카카오 토큰과 응답 원문은 로그에 남기지 않는다(단계와 상태 코드만).

import { z } from "zod";
import { hashKakaoId } from "#api/_lib/auth/kakao/audit.js";
import { callbackUrl, requireEnv } from "#api/_lib/auth/kakao/env.js";
import { kakaoAccountSchema } from "#api/_lib/auth/kakao/profile.js";

type KakaoAccount = z.output<typeof kakaoAccountSchema>;

interface KakaoUser {
  kakaoId: number;
  account: KakaoAccount;
}

const AUTHORIZE_URL = "https://kauth.kakao.com/oauth/authorize";
const TOKEN_URL = "https://kauth.kakao.com/oauth/token";
const ME_URL = "https://kapi.kakao.com/v2/user/me";
const UNLINK_URL = "https://kapi.kakao.com/v1/user/unlink";
const TIMEOUT_MS = 5000;
const FORM_TYPE = "application/x-www-form-urlencoded;charset=utf-8";

const tokenSchema = z.looseObject({ access_token: z.string().min(1) });
const meSchema = z.looseObject({
  id: z.number(),
  kakao_account: kakaoAccountSchema.nullish(),
});
const unlinkSchema = z.looseObject({ id: z.number() });

async function call(step: string, url: string, init: RequestInit) {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`kakao ${step} failed status=${response.status}`);
  }
  return response.json() as Promise<unknown>;
}

export function authorizeUrl(state: string): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", requireEnv("KAKAO_REST_API_KEY"));
  url.searchParams.set("redirect_uri", callbackUrl());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  return url.toString();
}

/** 인가 코드를 카카오 access token 으로 바꾼다. 토큰은 사용자 정보 한 번 읽는 데만 쓰고 버린다. */
export async function exchangeCode(code: string): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: requireEnv("KAKAO_REST_API_KEY"),
    redirect_uri: callbackUrl(),
    code,
    client_secret: requireEnv("KAKAO_CLIENT_SECRET"),
  });
  const json = await call("token", TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": FORM_TYPE },
    body,
  });
  return tokenSchema.parse(json).access_token;
}

/** 카카오 회원번호는 안전한 양의 정수여야 한다(kakao_links.kakao_id bigint). 아니면 던진다. */
export async function fetchKakaoUser(accessToken: string): Promise<KakaoUser> {
  const json = await call("me", ME_URL, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const me = meSchema.parse(json);
  if (!Number.isSafeInteger(me.id) || me.id <= 0) {
    throw new Error("kakao me: id is not a safe positive integer");
  }
  return { kakaoId: me.id, account: me.kakao_account ?? {} };
}

/** 관리자 키로 그 회원의 앱 연결을 끊는다(탈퇴, 마이페이지 해제). */
export async function unlinkKakaoUser(kakaoId: number): Promise<void> {
  const json = await call("unlink", UNLINK_URL, {
    method: "POST",
    headers: {
      Authorization: `KakaoAK ${requireEnv("KAKAO_ADMIN_KEY")}`,
      "Content-Type": FORM_TYPE,
    },
    body: new URLSearchParams({
      target_id_type: "user_id",
      target_id: String(kakaoId),
    }),
  });
  unlinkSchema.parse(json);
}

/**
 * 우리 쪽 연결 행은 이미 지웠다. 카카오 쪽 끊기가 실패해도 요청을 실패시키지 않고 false 와 로그(회원번호 HMAC)만 남긴다.
 * 끊었으면 true.
 */
export async function unlinkKakaoUserBestEffort(
  kakaoId: number,
  logLabel: string,
): Promise<boolean> {
  try {
    await unlinkKakaoUser(kakaoId);
    return true;
  } catch (error) {
    console.error(
      `${logLabel} kakao unlink failed kakao_id_hash=${hashKakaoId(kakaoId)}`,
      error instanceof Error ? error.message : "unknown",
    );
    return false;
  }
}
