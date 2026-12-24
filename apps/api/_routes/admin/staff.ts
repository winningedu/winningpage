// /api/admin/staff 루트 경로. 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/staff", staff) 로 붙인다.
// 하위 경로(/:profileId 와 그 아래)는 staff-detail.ts 가 같은 /staff 에 붙어 받는다.
//
// GET /api/admin/staff
//
// 관리자 목록 화면(adminMembers)이 한 번에 쓰는 목록, 권한 묶음 선택지, 메뉴 목록.
// 최고 관리자 전용 메뉴라 읽기도 최고 관리자만 된다(판정은 admin() 가드의 permission).
// 응답 모양은 packages/shared/staff/contract.ts 를 따른다.

import { mapBounded } from "@winning/core/concurrency/mapBounded.js";
import type {
  PermissionItem,
  StaffList,
} from "@winning/shared/staff/contract.js";
import { fetchAllRows } from "#api/_lib/console/paging.js";
import { admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { toItems } from "#api/_lib/staff/permissions.js";
import { readResources } from "#api/_lib/staff/resources.js";

const PERMISSION_READ_LIMIT = 8;

const guard = admin({
  permission: { key: "adminMembers" },
  unhandledMessage: "관리자 목록을 불러오지 못했습니다.",
  logLabel: "[admin/staff]",
});

export const staff = adminFactory
  .createApp()
  .get("/", guard, async (c) => {
    const supabase = c.var.supabaseAdmin;
    const [directory, roles, resources] = await Promise.all([
      fetchAllRows((from, to) =>
        supabase
          .from("admin_member_directory")
          .select("*")
          .order("invited_at", { ascending: false })
          .order("profile_id")
          .range(from, to),
      ),
      supabase.from("admin_roles").select("id, name, is_super").order("name"),
      readResources(supabase),
    ]);
    if (roles.error || resources.error) {
      throw new Error("staff list read failed");
    }
    // 실효 권한의 판정은 DB 함수 한 곳에만 있다(상세 화면과 같다). 관리자 수는 직원 수라 사람마다 부른다.
    const items = await mapBounded(
      directory,
      PERMISSION_READ_LIMIT,
      async (row) => {
        const effective = await supabase.rpc("fn_admin_effective_permissions", {
          p_profile_id: row.profile_id,
        });
        if (effective.error) throw new Error("staff permissions read failed");
        return {
          ...row,
          permissions: toItems(effective.data) as PermissionItem[],
        };
      },
    );
    return c.json({
      items,
      roles: roles.data ?? [],
      resources: resources.data ?? [],
    } satisfies StaffList);
  })
  .all("/", methodNotAllowed("GET"));
