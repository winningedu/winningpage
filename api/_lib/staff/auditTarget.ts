// 권한 변경 기록에 남길 대상 관리자의 그때 이메일과 이름.

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 이메일은 auth.users 에서 읽는다(profiles.email 은 회원이 고칠 수 있던 복사본이다). 이름은 profiles 에서 읽는다.
 * 읽지 못하면 던진다. 부르는 쪽은 쓰기 전에 불러, 기록할 수 없는 변경을 만들지 않는다.
 */
export async function readStaffTarget(
  admin: SupabaseClient,
  profileId: string,
): Promise<{ email: string | null; name: string | null }> {
  const [account, profile] = await Promise.all([
    admin.auth.admin.getUserById(profileId),
    admin.from("profiles").select("name").eq("id", profileId).maybeSingle(),
  ]);
  if (account.error || !account.data.user || profile.error) {
    throw new Error("staff audit target read failed");
  }
  return {
    email: account.data.user.email ?? null,
    name: profile.data?.name ?? null,
  };
}
