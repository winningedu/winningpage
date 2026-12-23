// 카카오 로그인 서버 설정. 값은 환경변수에서만 읽는다(두 사이트가 Vercel 프로젝트마다 다른 카카오 앱을 쓴다).
// 없거나 틀리면 기본값 없이 500 INTERNAL_ERROR 이고, 서버 로그에 변수 이름만 남긴다(값은 남기지 않는다).

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { CONFIG_ERROR_RESPONSE_MESSAGE } from "#api/_lib/httpResponse.js";
import { getEnv } from "#api/_lib/supabaseAdmin.js";

type KakaoKeyName =
  | "KAKAO_REST_API_KEY"
  | "KAKAO_CLIENT_SECRET"
  | "KAKAO_ADMIN_KEY";

/** 쿠키 암호화 키 재료의 최소 길이(openssl rand -base64 32 가 44자다). */
const MIN_SIGNING_SECRET_LENGTH = 32;

function configError(name: string): ProblemError {
  console.error(`[auth/kakao] 환경변수 ${name} 가 없거나 올바르지 않습니다.`);
  return new ProblemError(
    500,
    CONFIG_ERROR_RESPONSE_MESSAGE,
    PROBLEM_CODE.INTERNAL_ERROR,
  );
}

export function requireEnv(name: KakaoKeyName): string {
  const value = getEnv(name);
  if (!value) throw configError(name);
  return value;
}

export function signingSecret(): string {
  const value = getEnv("KAKAO_SIGNING_SECRET");
  if (value.length < MIN_SIGNING_SECRET_LENGTH) {
    throw configError("KAKAO_SIGNING_SECRET");
  }
  return value;
}

/** 사이트 origin. nice-identity-callback 과 같이 PUBLIC_SITE_URL, 없으면 VITE_SITE_URL 이다. 요청 Host 는 쓰지 않는다. */
export function siteOrigin(): string {
  try {
    return new URL(getEnv("PUBLIC_SITE_URL", "VITE_SITE_URL")).origin;
  } catch {
    throw configError("PUBLIC_SITE_URL");
  }
}

/** 카카오 앱에 등록하는 Redirect URI. */
export function callbackUrl(): string {
  return `${siteOrigin()}/api/auth/kakao/callback`;
}
