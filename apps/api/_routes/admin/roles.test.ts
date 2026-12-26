// GET, POST /api/admin/roles 계약 검증. 최고 관리자 전용 메뉴(adminRoles)다.

import { roleSchema, rolesListSchema } from "@winning/shared/roles/contract.js";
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

// 감사 행을 실제로 만들어 확인한다(vitest.setup.ts 가 기본으로 꺼 둔 것을 되돌린다).
vi.unmock("#api/_lib/accessLog/adminWrite.js");

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/roles" };

const ROLE_COLUMNS =
  "id, name, description, is_super, is_system, created_at, updated_at";
const ROLE_A = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "실무",
  description: null,
  is_super: false,
  is_system: true,
  created_at: "2026-11-01",
  updated_at: "2026-11-01",
};
const ROLE_B = {
  ...ROLE_A,
  id: "22222222-2222-4222-8222-222222222222",
  name: "추가",
};
const RESOURCES = [
  { key: "members", group_title: "회원", label: "회원", sort_order: 1 },
];

function superAdmin(isSuper: boolean) {
  kit.state.rpc.fn_is_super_admin = () => ({ data: isSuper, error: null });
}

const get = () => callRoute(route);
const post = (body: unknown) => callRoute(route, { method: "POST", body });
const inserts = () =>
  kit.state.inserts.filter((x) => x.table === "admin_roles");
const auditRows = () =>
  kit.state.inserts
    .filter((x) => x.table === "admin_access_logs")
    .map((x) => x.row);

beforeEach(() => {
  kit.state = createKitState();
  kit.db = createSectionDb({});
  kit.state.user = { id: "hq-1", email: "hq@t.local" };
  kit.state.rows.profiles = () => ({ role: "admin" });
  kit.state.rows.admin_roles = () => [ROLE_A, ROLE_B];
  kit.state.rows.admin_resources = () => RESOURCES;
  kit.state.rows.admin_role_permissions = () => [
    { role_id: ROLE_A.id, resource_key: "members", level: "edit" },
    { role_id: ROLE_A.id, resource_key: "tenants", level: "view" },
  ];
  superAdmin(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/roles", () => {
  test("최고 관리자가 아니면 403 이고 읽지 않는다", async () => {
    superAdmin(false);

    const r = await get();

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "FORBIDDEN" });
    expect(kit.state.reads.map((x) => x.table)).not.toContain("admin_roles");
  });

  test("묶음마다 권한 항목을 붙이고 메뉴 목록을 함께 준다", async () => {
    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        {
          ...ROLE_A,
          permissions: [
            { resourceKey: "members", level: "edit" },
            { resourceKey: "tenants", level: "view" },
          ],
        },
        { ...ROLE_B, permissions: [] },
      ],
      resources: RESOURCES,
      total: 2,
    });
    expect(r.body).not.toHaveProperty("ok");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(rolesListSchema.safeParse(r.body).success).toBe(true);
    const read = kit.state.reads.find((x) => x.table === "admin_roles");
    expect(read?.select).toBe(ROLE_COLUMNS);
    expect(
      kit.state.orders
        .filter((x) => x.table === "admin_roles")
        .map((x) => x.column),
    ).toEqual(["created_at", "id"]);
  });

  test("만든 순, 같은 시각은 id 순이고 1000개가 넘어도 건수를 다 센다", async () => {
    const many = Array.from({ length: 1005 }, (_, i) => ({
      ...ROLE_A,
      id: `r-${String(1004 - i).padStart(4, "0")}`,
      created_at: `2026-11-0${1 + (i % 5)}`,
    }));
    kit.db = createSectionDb({ admin_roles: many });
    const expected = [...many]
      .sort(
        (a, b) =>
          a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
      )
      .map((row) => row.id);

    const r = await get();

    const { items, total } = r.body as {
      items: { id: string }[];
      total: number;
    };
    expect(total).toBe(1005);
    expect(items.map((row) => row.id)).toEqual(expected.slice(0, 20));
  });

  test("1000행 뒤의 권한 항목도 묶음에 붙는다", async () => {
    const permissions = Array.from({ length: 1001 }, (_, i) => ({
      role_id: ROLE_A.id,
      resource_key: `k-${String(1000 - i).padStart(4, "0")}`,
      level: "view",
    }));
    kit.db = createSectionDb({
      admin_roles: [ROLE_A],
      admin_role_permissions: permissions,
    });

    const r = await get();

    const { items } = r.body as {
      items: { permissions: { resourceKey: string }[] }[];
    };
    expect(items[0]?.permissions.map((p) => p.resourceKey)).toEqual(
      permissions.map((p) => p.resource_key).sort(),
    );
  });
});

describe("GET /api/admin/roles 쪽 나눔과 검색", () => {
  // 만든 시각이 모두 같아 id 가 순서를 정한다.
  const many = Array.from({ length: 23 }, (_, i) => ({
    ...ROLE_A,
    id: `r-${String(22 - i).padStart(2, "0")}`,
    name: `묶음${22 - i}`,
  }));
  const list = async (query: Record<string, string>) => {
    const r = await callRoute(route, { query });
    const body = r.body as { items: { id: string }[]; total: number };
    return { status: r.status, ids: body.items?.map((x) => x.id), ...body };
  };
  beforeEach(() => {
    kit.db = createSectionDb({
      admin_roles: many,
      admin_role_permissions: [
        { role_id: "r-00", resource_key: "members", level: "edit" },
        { role_id: "r-21", resource_key: "members", level: "view" },
      ],
    });
  });

  test("한 쪽은 20개이고 전체 건수를 주며 그 쪽 묶음의 권한만 읽는다", async () => {
    const first = await list({});
    const second = await list({ page: "2" });

    expect(first.total).toBe(23);
    expect(first.ids).toHaveLength(20);
    expect(second.total).toBe(23);
    expect(second.ids).toEqual(["r-20", "r-21", "r-22"]);
    const read = kit.db.calls
      .filter((x) => x.table === "admin_role_permissions")
      .at(-1);
    expect(read?.filters).toContainEqual(["role_id", "in", second.ids]);
  });

  test("끝을 넘은 쪽은 빈 목록과 전체 건수를 준다", async () => {
    const r = await list({ page: "9" });

    expect(r.status).toBe(200);
    expect(r.ids).toEqual([]);
    expect(r.total).toBe(23);
  });

  test.each(["0", "1.5", "3abc"])("page=%s 는 400 이다", async (page) => {
    expect((await list({ page })).status).toBe(400);
  });

  test("검색어는 이름과 설명에서 DB 가 찾고 건수도 검색 결과다", async () => {
    kit.db = createSectionDb({
      admin_roles: [
        { ...ROLE_A, id: "r1", name: "운영팀" },
        { ...ROLE_A, id: "r2", name: "재무팀" },
        { ...ROLE_A, id: "r3", name: "지원", description: "재무 지원" },
      ],
      admin_role_permissions: [],
    });

    expect(await list({ q: "재무" })).toMatchObject({
      ids: ["r2", "r3"],
      total: 2,
    });
    expect((await list({ q: "  " })).total).toBe(3);
    expect((await list({ q: 'a,b)"%' })).total).toBe(0);
  });
});

describe("GET, POST 가 아닌 메서드", () => {
  test("405 이고 Allow 가 GET, HEAD, POST 다", async () => {
    const r = await callRoute(route, { method: "DELETE" });

    expect(r.status).toBe(405);
    expect(r.body).toMatchObject({ code: "METHOD_NOT_ALLOWED" });
    expect(r.headers.allow).toBe("GET, HEAD, POST");
  });
});

describe("POST /api/admin/roles", () => {
  const BODY = { name: "추가", description: null, reason: "신설" };

  beforeEach(() => {
    kit.state.rows.admin_roles = () => ROLE_B;
  });

  test("최고 관리자가 아니면 403 이고 쓰지 않는다", async () => {
    superAdmin(false);

    const r = await post({ name: "추가", description: null, reason: "신설" });

    expect(r.status).toBe(403);
    expect(inserts()).toEqual([]);
  });

  test("name 과 description 만 넣고 201 로 만든 행을 돌려준다", async () => {
    const r = await post({
      name: "  추가 ",
      description: " 설명 ",
      reason: "신설",
    });

    expect(r.status).toBe(201);
    expect(r.body).toEqual(ROLE_B);
    expect(roleSchema.safeParse(r.body).success).toBe(true);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).not.toHaveProperty("ok");
    expect(inserts()).toEqual([
      { table: "admin_roles", row: { name: "추가", description: "설명" } },
    ]);
  });

  test("빈 설명은 null 로 넣는다", async () => {
    await post({ name: "추가", description: "  ", reason: "신설" });

    expect(inserts()[0]?.row).toEqual({ name: "추가", description: null });
  });

  test.each([
    ["is_super", { ...BODY, is_super: true }],
    ["is_system", { ...BODY, is_system: true }],
    ["모르는 키", { ...BODY, id: "x" }],
    ["description 없음", { name: "추가", reason: "신설" }],
    ["reason 없음", { name: "추가", description: null }],
    ["reason 공백", { ...BODY, reason: "   " }],
    ["reason 201자", { ...BODY, reason: "가".repeat(201) }],
    ["body 없음", undefined],
  ])("%s 는 400 이고 쓰지 않는다", async (_label, body) => {
    const r = await post(body);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(inserts()).toEqual([]);
  });

  test("공백뿐인 이름은 400 이고 옛 문구를 쓴다", async () => {
    const r = await post({ ...BODY, name: "   " });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "name", message: "권한 묶음 이름을 입력해 주세요." }],
    });
    expect(inserts()).toEqual([]);
  });

  test("DB 오류는 500 이고 원문을 싣지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.insertErrors.admin_roles = { message: "secret 홍길동" };

    const r = await post(BODY);

    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("홍길동");
  });
});

describe("POST /api/admin/roles 접근 기록", () => {
  beforeEach(() => {
    kit.state.rows.admin_roles = () => ROLE_B;
  });

  test("만든 묶음 id, 사유, 대상 이름, 저장한 이름을 남기고 행위자는 그대로다", async () => {
    const r = await callRoute(route, {
      method: "POST",
      body: { name: " 추가 ", description: "설명", reason: "  신설 " },
      query: { id: ROLE_A.id },
    });

    expect(r.status).toBe(201);
    expect(auditRows()).toEqual([
      expect.objectContaining({
        profile_id: "hq-1",
        actor_email: "hq@t.local",
        action: "create",
        resource_key: "adminRoles",
        target_id: ROLE_B.id,
        reason: "신설",
        meta: expect.objectContaining({
          status: 201,
          target: "추가",
          after: { name: "추가" },
        }),
      }),
    ]);
    expect(auditRows()[0]?.meta).not.toHaveProperty("before");
  });

  test("저장이 실패하면 after 를 남기지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.insertErrors.admin_roles = { code: "XX000" };

    const r = await post({ name: "추가", description: null, reason: "신설" });

    expect(r.status).toBe(500);
    expect(auditRows()[0]).toMatchObject({ reason: "신설" });
    expect(auditRows()[0]?.meta).not.toHaveProperty("after");
  });
});
