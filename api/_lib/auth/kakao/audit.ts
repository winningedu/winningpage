// 카카오 연결 로그의 회원번호 가리기. 로그에는 카카오 회원번호 원문을 남기지 않고 이 HMAC 만 남긴다.
// 키는 KAKAO_SIGNING_SECRET 에서 HKDF 로 따로 만든다(쿠키 암호화 키와 섞이지 않게).

import { createHmac, hkdfSync } from "node:crypto";
import { signingSecret } from "./env.js";

const LOG_KEY_INFO = "winningpage kakao log id";
const HASH_HEX_LENGTH = 32;

/** 같은 회원번호는 같은 값이라 로그끼리 묶어 볼 수 있다. 비밀값이 없으면 던지지 않고 "unavailable"(로그 때문에 요청을 실패시키지 않는다). */
export function hashKakaoId(kakaoId: number): string {
  let secret: string;
  try {
    secret = signingSecret();
  } catch {
    return "unavailable";
  }
  const key = Buffer.from(hkdfSync("sha256", secret, "", LOG_KEY_INFO, 32));
  return createHmac("sha256", key)
    .update(String(kakaoId))
    .digest("hex")
    .slice(0, HASH_HEX_LENGTH);
}
