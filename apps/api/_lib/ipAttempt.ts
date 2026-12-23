// 로그인 전 공개 라우트의 IP 당 시도 한도. DB 함수 fn_take_ip_attempt 가 ip_attempts 에 시간 창 안의 시도를 세고,
// 한도에 닿으면 WC109 로 거절하고 기록하지 않는다. 서버리스라 메모리 카운터 대신 DB 로 센다.
// 가입 이메일 상태 조회(signup)와 상담 신청(consult)이 같이 쓴다.

import type { SupabaseClient } from "@supabase/supabase-js";

export interface IpAttemptLimit {
  scope: string;
  max: number;
  windowSeconds: number;
}

/** 시도 한 번을 센다. 한도 안이면 true, 한도에 닿았으면 false. 그 밖의 DB 오류는 던진다. */
export async function takeIpAttempt(
  admin: SupabaseClient,
  ip: string,
  limit: IpAttemptLimit,
): Promise<boolean> {
  const { error } = await admin.rpc("fn_take_ip_attempt", {
    p_scope: limit.scope,
    p_ip: ip,
    p_max: limit.max,
    p_window_seconds: limit.windowSeconds,
  });
  if (error?.code === "WC109") return false;
  if (error) throw new Error(error.message, { cause: error });
  return true;
}
