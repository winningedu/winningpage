// 가입 RPC 는 프로필 시간대를 Auth 메타데이터 time_zone 에서 읽는다(fn_signup_time_zone).
// 가입을 확정하는 브라우저의 시간대를 RPC 전에 적는다. 모르면 기본값 없이 거절한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";

export async function recordSignupTimeZone(
  admin: SupabaseClient,
  userId: string,
  timeZone: string | undefined,
): Promise<void> {
  if (!timeZone) throw new TimeZoneRequiredError();
  const { error } = await admin.auth.admin.updateUserById(userId, {
    user_metadata: { time_zone: timeZone },
  });
  // Hono onError 는 Error 인스턴스만 잡는다.
  if (error) throw new Error(`가입 시간대 기록 실패: ${error.message}`);
}
