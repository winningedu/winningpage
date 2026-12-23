// 콘솔 요청의 행위자. fn_console_actor 가 돌려준 값을 핸들러가 쓰기 좋은 모양으로 담는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@winning/core/db/database.types.js";
import type {
  ConsoleActor,
  ConsoleActorKind,
} from "#api/_lib/console/types.js";

/** fn_console_actor 가 돌려준 행위자. 본사 직접(hq)은 감사 로그에만 쓰고 여기 오지 않는다. */
export type ResolvedConsoleActor = ConsoleActor & {
  kind: Exclude<ConsoleActorKind, "hq">;
};

type ConsoleActorRow =
  Database["public"]["Functions"]["fn_console_actor"]["Returns"][number];

/**
 * fn_console_actor 는 항상 한 행을 돌려주고 kind 'none' 은 콘솔 권한 없음이다. 그때 null.
 * 조회 자체가 실패하면 권한 없음으로 오인하지 않도록 예외를 던진다.
 */
export async function resolveConsoleActor(
  admin: SupabaseClient,
  profileId: string,
): Promise<ResolvedConsoleActor | null> {
  const { data, error } = await admin.rpc("fn_console_actor", {
    p_profile_id: profileId,
  });
  const row = (data as ConsoleActorRow[] | null)?.[0];
  if (error || !row) throw new Error("console actor lookup failed");
  if (row.kind === "none") return null;
  if (!row.tenant_id) throw new Error("console actor has no tenant");

  let loginId: string | null = null;
  if (row.teacher_id) {
    const { data: teacher, error: teacherError } = await admin
      .from("teachers")
      .select("login_id")
      .eq("id", row.teacher_id)
      .maybeSingle();
    if (teacherError) throw new Error("console actor lookup failed");
    loginId = teacher?.login_id ?? null;
  }

  let readOnly = false;
  if (row.proxy_session_id) {
    const { data: session, error: sessionError } = await admin
      .from("proxy_sessions")
      .select("reason")
      .eq("id", row.proxy_session_id)
      .maybeSingle();
    if (sessionError || !session)
      throw new Error("console actor lookup failed");
    readOnly = session.reason === "read_only";
  }

  return {
    kind: row.kind as ResolvedConsoleActor["kind"],
    tenantId: row.tenant_id,
    teacherId: row.teacher_id,
    classIds: row.class_ids ?? [],
    proxySessionId: row.proxy_session_id,
    mustChangePassword: row.must_change_password ?? false,
    loginId,
    readOnly,
  };
}
