// GET /api/admin/staff 계약 검증. 최고 관리자 전용 메뉴(adminMembers)라 일반 관리자는 읽기도 403 이다.

import { staffListSchema } from "@winning/shared/staff/contract.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createSectionAdmin,
  createSectionDb,
  type SectionDb,
} from "#api/_lib/admin-sections/sectionTestKit.js";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  // 여기 둔 테이블만 정렬, range, 1000행 상한을 흉내 내는 메모리 DB 가 읽는다.
  db: null as unknown as SectionDb,
}));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createSectionAdmin(kit.state, kit.db),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/staff" };

const get = (method = "GET") => callRoute(route, { method });

const DIRECTORY = [
  {
    profile_id: "p-1",
    status: "active",
    member_name: "김관리",
    invited_at: "2026-11-02",
  },
  {
    profile_id: "p-2",
    status: "invited",
    member_name: "이관리",
    invited_at: "2026-11-01",
  },
];
const ROLES = [{ id: "r-1", name: "실무", is_super: false }];
const RESOURCES = [
  { key: "adminMembers", group_title: "관리자", label: "직원", sort_order: 1 },
];

function superAdmin(isSuper: boolean) {
  kit.state.rpc.fn_is_super_admin = () => ({ data: isSuper, error: null });
  // 모든 메뉴 edit 를 가진 일반 관리자여도 최고 관리자 전용 메뉴는 열리지 않아야 한다.
  kit.state.rpc.fn_admin_effective_permissions = () => ({
    data: [
      { resource_key: "adminMembers", level: "edit" },
      { resource_key: "adminRoles", level: "edit" },
    ],
    error: null,
  });
}

// 사람마다 다른 실효 권한. 가드(최고 관리자 확인)는 이 함수를 쓰지 않는다.
function memberPermissions(
  byProfile: Record<string, { resource_key: string; level: string }[]>,
) {
  kit.state.rpc.fn_admin_effective_permissions = (args) => ({
    data: byProfile[String(args.p_profile_id)] ?? [],
    error: null,
  });
}

let resourceFilters: Record<string, unknown>;

beforeEach(() => {
  kit.state = createKitState();
  kit.db = createSectionDb({});
  kit.state.user = { id: "hq-1", email: "hq@t.local" };
  kit.state.rows.profiles = () => ({ role: "admin" });
  kit.state.rows.admin_member_directory = () => DIRECTORY;
  kit.state.rows.admin_roles = () => ROLES;
  kit.state.rows.admin_resources = (filters) => {
    resourceFilters = filters;
    return RESOURCES;
  };
  superAdmin(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/staff", () => {
  // PostgREST 는 한 번에 1000행까지만 주므로 그 뒤의 행도 이어 읽어야 한다.
  test("관리자가 1000명이 넘어도 최근 초대순, 같은 시각은 id 순으로 전부 준다", async () => {
    const many = Array.from({ length: 1005 }, (_, i) => ({
      profile_id: `p-${String(1004 - i).padStart(4, "0")}`,
      invited_at: `2026-11-0${1 + (i % 5)}`,
    }));
    kit.db = createSectionDb({ admin_member_directory: many });
    memberPermissions({});
    const expected = [...many]
      .sort(
        (a, b) =>
          b.invited_at.localeCompare(a.invited_at) ||
          a.profile_id.localeCompare(b.profile_id),
      )
      .map((row) => row.profile_id);

    const r = await get();

    const { items } = r.body as { items: { profile_id: string }[] };
    expect(items.map((row) => row.profile_id)).toEqual(expected);
  });

  test("최고 관리자가 아니면 edit 권한이 있어도 403 이고 아무것도 읽지 않는다", async () => {
    superAdmin(false);

    const r = await get();

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(kit.state.reads.map((x) => x.table)).not.toContain(
      "admin_member_directory",
    );
  });

  test("목록, 권한 묶음, 메뉴를 한 객체로 돌려주고 ok 필드는 없다", async () => {
    memberPermissions({});

    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: DIRECTORY.map((row) => ({ ...row, permissions: [] })),
      roles: ROLES,
      resources: RESOURCES,
    });
    expect(r.body).not.toHaveProperty("ok");
    expect(staffListSchema.safeParse(r.body).success).toBe(true);
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  // REV-01#19: 특정 권한을 가진 사람을 가려 보려면 목록이 사람마다의 실효 권한을 싣는다.
  test("목록의 사람마다 실효 권한을 싣는다", async () => {
    memberPermissions({
      "p-1": [{ resource_key: "refundRequests", level: "edit" }],
      "p-2": [{ resource_key: "revenue", level: "download" }],
    });

    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      items: [
        {
          profile_id: "p-1",
          permissions: [{ resourceKey: "refundRequests", level: "edit" }],
        },
        {
          profile_id: "p-2",
          permissions: [{ resourceKey: "revenue", level: "download" }],
        },
      ],
    });
  });

  test("실효 권한을 읽지 못하면 500 이다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.rpc.fn_admin_effective_permissions = () => ({
      data: null,
      error: { message: "boom" },
    });

    const r = await get();

    expect(r.status).toBe(500);
  });

  test("GET 이외의 메서드는 405 이고 Allow 가 GET, HEAD 다", async () => {
    const r = await get("POST");

    expect(r.status).toBe(405);
    expect(r.body).toMatchObject({ code: "METHOD_NOT_ALLOWED" });
    expect(r.headers.allow).toBe("GET, HEAD");
  });

  test("정렬과 필터가 옛 화면과 같다", async () => {
    await get();

    const read = (table: string) =>
      kit.state.reads.find((x) => x.table === table);
    expect(
      kit.state.orders
        .filter((x) => x.table === "admin_member_directory")
        .map((x) => x.column),
    ).toEqual(["invited_at", "profile_id"]);
    expect(read("admin_roles")?.orderBy).toEqual({
      column: "name",
      ascending: true,
    });
    expect(read("admin_roles")?.select).toBe("id, name, is_super");
    expect(read("admin_resources")?.orderBy?.column).toBe("sort_order");
    expect(resourceFilters).toEqual({ is_active: true });
  });
});
