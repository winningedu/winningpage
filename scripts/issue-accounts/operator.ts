// 감사 로그의 작업자. 이메일이 활성 회원 한 명이어야 한다.
// 비밀 열쇠를 가진 사람은 이미 모든 권한이 있어 관리자인지는 보지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Actor } from "@winning/api/_lib/issued-account/types.js";
import { query } from "./db.js";
import { CliError } from "./errors.js";

export async function operatorActor(
  admin: SupabaseClient,
  email: string,
): Promise<Actor> {
  const profiles = await query<{ id: string; is_active: boolean | null }[]>(
    admin.from("profiles").select("id, is_active").eq("email", email),
  );
  const [member, second] = profiles.filter((p) => p.is_active !== false);
  if (!member || second) throw new CliError("OPERATOR_NOT_FOUND");
  return { userId: member.id, ip: null };
}
