// 조회수 RPC(increment_board_view)용 클라이언트. 하루 1회 중복 방지가 요청 헤더의 IP 로 키를 만들므로
// 보는 사람의 IP 를 그대로 실어 보낸다(서버 함수의 IP 가 키가 되면 모든 방문이 한 사람으로 묶인다).
// RPC 는 service_role 만 실행할 수 있어(anon, authenticated EXECUTE 회수) secret 키 클라이언트를 쓴다.
// 헤더를 요청마다 달리 실어야 해서 createSupabaseAdmin 의 공유 클라이언트를 쓰지 않는다.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@winning/core/db/database.types.js";
import {
  getEnv,
  SUPABASE_CONFIG_ERROR_MESSAGE,
} from "#api/_lib/supabaseAdmin.js";

export function createSupabaseViewerClient(viewer: {
  ip: string;
}): SupabaseClient<Database> {
  const url = getEnv(
    "WINNING_SUPABASE_URL",
    "SUPABASE_URL",
    "VITE_SUPABASE_URL",
  );
  const key = getEnv("SUPABASE_SECRET_KEY");
  if (!url || !key) throw new Error(SUPABASE_CONFIG_ERROR_MESSAGE);
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-forwarded-for": viewer.ip } },
  });
}
