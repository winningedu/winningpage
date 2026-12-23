// diagnosis_reports select 정책("diagnosis_reports select own linked admin")의 서버 미러.
// 본인(profile_id = auth.uid()), 승인된 연결의 학부모(fn_is_linked_pair), 관리자(is_winning_admin) 만 읽는다.
// 라우트는 service role 로 읽으므로 RLS 가 막아 주지 않는다. 이 함수가 그 자리를 대신한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { allInOrder } from "@winning/core/concurrency/allInOrder.js";
import { checkLinkedPair } from "#api/_lib/goal/repo.js";

// is_winning_admin() 이 허용하는 역할 4종(supabase/migrations 의 같은 이름 함수).
const ADMIN_ROLES = new Set([
  "admin",
  "admin_basic",
  "admin_manager",
  "admin_master",
]);

async function isWinningAdmin(
  supabaseAdmin: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return ADMIN_ROLES.has(String(data?.role ?? ""));
}

export async function canReadDiagnosisReports(
  supabaseAdmin: SupabaseClient,
  viewerId: string,
  profileId: string,
): Promise<boolean> {
  if (viewerId === profileId) return true;
  const [linked, admin] = await allInOrder(
    checkLinkedPair(supabaseAdmin, viewerId, profileId),
    isWinningAdmin(supabaseAdmin, viewerId),
  );
  return linked || admin;
}
