import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../../src/types/database.types.js";

// 관리자 본인 토큰으로 만든 클라이언트(auth.uid() 로 권한을 확인하는 함수용).
export type UserDb = SupabaseClient<Database>;
