// 감사 로그의 작업자. 이메일이 활성 관리자 한 명이어야 한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Actor } from "@winning/api/_lib/issued-account/types.js";
import { query } from "./db.js";
import { CliError } from "./errors.js";

export async function operatorActor(
  admin: SupabaseClient,
  email: string,
): Promise<Actor> {
  const profiles = await query<{ id: string }[]>(
    admin.from("profiles").select("id").eq("email", email),
  );
  const members = await query<{ profile_id: string }[]>(
    admin
      .from("admin_members")
      .select("profile_id")
      .in(
        "profile_id",
        profiles.map((p) => p.id),
      )
      .eq("status", "active"),
  );
  const [member, second] = members;
  if (!member || second) throw new CliError("OPERATOR_NOT_ADMIN");
  return { userId: member.profile_id, ip: null };
}
