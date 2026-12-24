// 카카오 연결 감사 로그와 회원번호 가리기. 로그에는 카카오 회원번호 원문을 남기지 않고 HMAC 만 남긴다.
// 키는 KAKAO_SIGNING_SECRET 에서 HKDF 로 따로 만든다(쿠키 암호화 키와 섞이지 않게).

import { createHmac, hkdfSync } from "node:crypto";
import { signingSecret } from "#api/_lib/auth/kakao/env.js";

/** 연결, 해제 한 번의 감사 항목. 출처는 일어난 곳(가입, 비밀번호 연결 로그인, 마이페이지, 카카오 웹훅, 탈퇴)이다. */
interface KakaoAuditEntry {
  event: "link" | "unlink";
  source: "signup" | "link-login" | "mypage" | "webhook" | "withdraw";
  userId: string;
  kakaoId: number;
  /** unlinked_local_only 는 우리 행만 지우고 카카오 쪽 끊기는 실패했다는 뜻이다. */
  outcome: "linked" | "unlinked" | "unlinked_local_only";
}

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

/** 연결, 해제가 일어날 때마다 구조화 info 로그 한 줄(회원 id, 회원번호 HMAC, 출처, 결과). 개인정보와 회원번호 원문은 싣지 않는다. */
export function auditKakaoLink(entry: KakaoAuditEntry): void {
  console.info(
    JSON.stringify({
      audit: "kakao_link",
      event: entry.event,
      source: entry.source,
      userId: entry.userId,
      kakaoIdHash: hashKakaoId(entry.kakaoId),
      outcome: entry.outcome,
    }),
  );
}
