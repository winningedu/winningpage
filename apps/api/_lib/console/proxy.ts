// 본사 권한 판정(대행 라우트 start, end와 기관 학교 관리자 발급 라우트가 함께 쓴다).
// 판정은 DB 함수 fn_admin_effective_permissions 에 맡긴다(화면과 같은 술어, admin/send-message.ts 와 같은 방식).
// 리소스 키 teacherConsoleProxy 는 data SQL(admin_resources)이 만든다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { levelAllows } from "@winning/shared/admin-permission/menu.js";

export const PROXY_RESOURCE_KEY = "teacherConsoleProxy";

/** 조회 자체가 실패하면 권한 없음으로 오인하지 않도록 예외를 던진다. */
export async function hasAdminEditPermission(
  admin: SupabaseClient,
  profileId: string,
  resourceKey: string,
): Promise<boolean> {
  const { data, error } = await admin.rpc("fn_admin_effective_permissions", {
    p_profile_id: profileId,
  });
  if (error) throw new Error("admin permission lookup failed");
  return ((data ?? []) as { resource_key?: string; level?: string }[]).some(
    (row) => row.resource_key === resourceKey && row.level === "edit",
  );
}

/** 읽기 권한: view 이상(view, download, edit). none 이거나 행이 없으면 거부한다. */
export async function hasAdminViewPermission(
  admin: SupabaseClient,
  profileId: string,
  resourceKey: string,
): Promise<boolean> {
  const { data, error } = await admin.rpc("fn_admin_effective_permissions", {
    p_profile_id: profileId,
  });
  if (error) throw new Error("admin permission lookup failed");
  return ((data ?? []) as { resource_key?: string; level?: string }[]).some(
    (row) => row.resource_key === resourceKey && levelAllows(row.level, "view"),
  );
}

/** 읽기 전용 대행(결정 116)의 시작, 종료와 기관 목록용. */
export function hasProxyViewPermission(
  admin: SupabaseClient,
  profileId: string,
): Promise<boolean> {
  return hasAdminViewPermission(admin, profileId, PROXY_RESOURCE_KEY);
}

export function hasProxyEditPermission(
  admin: SupabaseClient,
  profileId: string,
): Promise<boolean> {
  return hasAdminEditPermission(admin, profileId, PROXY_RESOURCE_KEY);
}
