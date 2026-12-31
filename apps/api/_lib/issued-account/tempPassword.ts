// 발급 계정의 임시 비밀번호 판정. 값은 Auth 에 없고 issued_accounts 의 해시에만 있다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyTempPassword } from "#api/_lib/console/teacherAccounts.js";

// 발급 아이디 모양(wp + 학년도 2자리 + I, O 를 뺀 영문 4자리). 선생님과 일반 회원은 이 표를 읽지 않는다.
// 와일드카드 글자가 없는 모양이라 ilike 에 그대로 넣어 대소문자 없이 견줄 수 있다.
const ISSUED_ID_PATTERN = /^wp\d{2}[a-hj-np-z]{4}$/;

// 살아 있는 해시가 없는 발급 모양 아이디에도 한 번 견줘 응답 시간을 맞춘다. 결과는 쓰지 않는다.
const DUMMY_HASH =
  "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export type TempPasswordCheck =
  // expiresAt 은 DB 가 준 문자열 그대로다. Date 를 거치면 마이크로초가 잘려 되돌리기가 거절된다.
  | { outcome: "match"; profileId: string; hash: string; expiresAt: string }
  | { outcome: "expired" }
  | { outcome: "none" }
  | { outcome: "failed" };

/** identifier 는 normalizeIdentifier 를 거친 값이다. */
export async function checkTempPassword(
  admin: SupabaseClient,
  identifier: string,
  password: string,
  { alwaysCompare = false } = {},
): Promise<TempPasswordCheck> {
  // 처음 로그인은 Auth 를 거치지 않고 거절하므로, 어떤 식별자든 한 번 견줘 응답 시간을 맞춘다.
  if (!ISSUED_ID_PATTERN.test(identifier)) {
    if (alwaysCompare) await verifyTempPassword(password, DUMMY_HASH);
    return { outcome: "none" };
  }
  const { data, error } = await admin
    .from("issued_accounts")
    .select(
      "profile_id, temp_password_hash, temp_expires_at, profiles!inner(username)",
    )
    .ilike("profiles.username", identifier)
    .maybeSingle();
  if (error) return { outcome: "failed" };
  const hash = data?.temp_password_hash;
  const matched = await verifyTempPassword(password, hash ?? DUMMY_HASH);
  if (!hash || !matched) return { outcome: "none" };
  if (Date.parse(data.temp_expires_at) <= Date.now()) {
    return { outcome: "expired" };
  }
  return {
    outcome: "match",
    profileId: data.profile_id,
    hash,
    expiresAt: data.temp_expires_at,
  };
}
