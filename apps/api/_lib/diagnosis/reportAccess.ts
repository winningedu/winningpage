// diagnosis_reports 를 읽을 수 있는 사람. 본인(profile_id = auth.uid())과 관리자(is_winning_admin)는 전부,
// 승인된 연결(fn_is_linked_pair, 양방향)도 읽는다. 그 가운데 보는 사람이 연결의 학부모면
// 학부모 판정(_lib/premium/parentView.ts)을 통과한 행만 읽는다. 자녀가 학부모 자료를 읽으면 판정이 없다.
// 라우트는 service role 로 읽으므로 RLS 가 막아 주지 않는다. 이 함수가 그 자리를 대신한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { allInOrder } from "@winning/core/concurrency/allInOrder.js";
import { checkLinkedPair } from "#api/_lib/goal/repo.js";
import { isParentOfChild } from "#api/_lib/growth/report/parentAccess.js";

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

/** parent 는 행마다 학부모 판정을 거쳐야 하는 사람, all 은 판정 없이 읽는 사람. */
export async function diagnosisReportAccess(
  supabaseAdmin: SupabaseClient,
  viewerId: string,
  profileId: string,
): Promise<"all" | "parent" | "none"> {
  if (viewerId === profileId) return "all";
  const [linked, admin] = await allInOrder(
    checkLinkedPair(supabaseAdmin, viewerId, profileId),
    isWinningAdmin(supabaseAdmin, viewerId),
  );
  if (admin) return "all";
  if (!linked) return "none";
  return (await isParentOfChild(supabaseAdmin, viewerId, profileId))
    ? "parent"
    : "all";
}
