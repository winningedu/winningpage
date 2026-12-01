// 조회수 RPC(increment_board_view)용 클라이언트. 하루 1회 중복 방지가 요청 헤더의 IP 와 UA 로 키를 만들므로
// 보는 사람의 값을 그대로 실어 보낸다(서버 함수의 IP 가 키가 되면 모든 방문이 한 사람으로 묶인다).
// RPC 는 anon 에 열려 있어 publishable 키 클라이언트를 쓴다(브라우저가 부르던 것과 같은 권한).

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../../src/types/database.types.js";
import { getEnv } from "../supabaseAdmin.js";

export function createSupabaseViewerClient(viewer: {
  ip: string;
  userAgent: string;
}): SupabaseClient<Database> {
  return createClient<Database>(
    getEnv("WINNING_SUPABASE_URL", "SUPABASE_URL", "VITE_SUPABASE_URL"),
    getEnv("VITE_SUPABASE_PUBLISHABLE_KEY"),
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: {
          "x-forwarded-for": viewer.ip,
          "user-agent": viewer.userAgent,
        },
      },
    },
  );
}
