// PUT /api/admin/roles/:id/permissions 계약 검증. 묶음의 권한 항목을 지우고 다시 넣는다(옛 화면과 같다).

import { savedItemsSchema } from "@winning/shared/staff/detail.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

// 감사 행을 확인하려고 vitest.setup.ts 의 no-op 대체를 끈다.
vi.unmock("#api/_lib/accessLog/adminWrite.js");

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/roles/:id/permissions" };

const P = "11111111-1111-4111-8111-111111111111";
const REASON = "권한 조정";
// REV-01#18: 다운로드는 조회와 따로 주는 권한 단계라 그대로 저장돼야 한다.
const ITEMS = [
  { resourceKey: "members", level: "download" },
  { resourceKey: "tenants", level: "edit" },
];

function superAdmin(isSuper: boolean) {
  kit.state.rpc.fn_is_super_admin = () => ({ data: isSuper, error: null });
}

const put = (body: unknown, id: string = P) =>
  callRoute(route, { method: "PUT", body: body, query: { id } });

const writes = () =>
  kit.state.events.filter(
    (e) =>
      /^(delete|insert|update|upsert):/.test(e) &&
      e !== "insert:admin_access_logs",
  );
const permissionInserts = () =>
  kit.state.inserts.filter((i) => i.table !== "admin_access_logs");
const auditRows = () =>
  kit.state.inserts
    .filter((i) => i.table === "admin_access_logs")
    .map((i) => i.row as Record<string, unknown>);

beforeEach(() => {
  kit.state = createKitState();
  kit.state.user = { id: "hq-1", email: "hq@t.local" };
  kit.state.rows.profiles = () => ({ role: "admin" });
  kit.state.rows.admin_roles = (f) => (f.id === P ? { id: P } : null);
  kit.state.rows.admin_resources = (f) =>
    (f.key as string[]).filter((key) => ["members", "tenants"].includes(key))
      .length > 0
      ? (f.key as string[])
          .filter((key) => ["members", "tenants"].includes(key))
          .map((key) => ({ key }))
      : [];
  superAdmin(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PUT /api/admin/roles/:id/permissions", () => {
  test("최고 관리자가 아니면 403 이고 쓰지 않는다", async () => {
    superAdmin(false);

    const r = await put({ reason: REASON, items: ITEMS });

    expect(r.status).toBe(403);
    expect(writes()).toEqual([]);
  });

  test("지운 뒤 role_id, resource_key, level 만 넣고 저장한 목록을 돌려준다", async () => {
    const r = await put({ reason: REASON, items: ITEMS });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: ITEMS });
    expect(r.body).not.toHaveProperty("ok");
    expect(writes()).toEqual([
      "delete:admin_role_permissions",
      "insert:admin_role_permissions",
    ]);
    expect(kit.state.deletes).toEqual([
      { table: "admin_role_permissions", filters: { role_id: P } },
    ]);
    expect(permissionInserts()).toEqual([
      {
        table: "admin_role_permissions",
        row: [
          { role_id: P, resource_key: "members", level: "download" },
          { role_id: P, resource_key: "tenants", level: "edit" },
        ],
      },
    ]);
  });

  test("빈 목록이면 지우기만 한다", async () => {
    const r = await put({ reason: REASON, items: [] });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
    expect(writes()).toEqual(["delete:admin_role_permissions"]);
  });

  test("없는 권한 묶음은 404 이고 쓰지 않는다", async () => {
    const r = await put(
      { reason: REASON, items: ITEMS },
      "8a2d3b4c-5e6f-4071-9b8c-0d1e2f3a4b5c",
    );

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    expect(writes()).toEqual([]);
  });

  test("모르는 메뉴 키는 400 이고 쓰지 않는다", async () => {
    const r = await put({
      reason: REASON,
      items: [...ITEMS, { resourceKey: "nope", level: "view" }],
    });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "items.2.resourceKey" }],
    });
    expect(writes()).toEqual([]);
  });

  test.each([
    ["body 없음", undefined],
    ["items 없음", { reason: REASON }],
    ["모르는 키", { reason: REASON, items: ITEMS, roleId: "x" }],
    [
      "항목의 모르는 키",
      { reason: REASON, items: [{ ...ITEMS[0], granted_by: "x" }] },
    ],
    [
      "잘못된 level",
      { reason: REASON, items: [{ resourceKey: "members", level: "admin" }] },
    ],
    [
      "빈 resourceKey",
      { reason: REASON, items: [{ resourceKey: "", level: "view" }] },
    ],
    ["중복 resourceKey", { reason: REASON, items: [ITEMS[0], ITEMS[0]] }],
    [
      "201개",
      {
        reason: REASON,
        items: Array.from({ length: 201 }, (_, i) => ({
          resourceKey: `k${i}`,
          level: "view",
        })),
      },
    ],
  ])("%s 는 400 이고 쓰지 않는다", async (_label, body) => {
    const r = await put(body);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(writes()).toEqual([]);
  });

  test("uuid 가 아닌 경로 id 는 400", async () => {
    const r = await put({ reason: REASON, items: ITEMS }, "nope");

    expect(r.status).toBe(400);
    expect(writes()).toEqual([]);
  });

  test.each([
    ["지우기", "deleteErrors"],
    ["넣기", "insertErrors"],
  ] as const)(
    "%s 가 실패하면 500 이고 원문을 싣지 않는다",
    async (_label, bag) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      kit.state[bag].admin_role_permissions = { message: "secret 홍길동" };

      const r = await put({ reason: REASON, items: ITEMS });

      expect(r.status).toBe(500);
      expect(JSON.stringify(r.body)).not.toContain("홍길동");
    },
  );
});

describe("PUT /api/admin/roles/:id/permissions 접근 기록", () => {
  beforeEach(() => {
    kit.state.rows.admin_roles = (f) =>
      f.id === P
        ? {
            name: "운영 담당",
            admin_role_permissions: [
              { resource_key: "members", level: "edit" },
            ],
          }
        : null;
  });

  test.each([
    ["reason 없음", { items: ITEMS }],
    ["reason 공백", { items: ITEMS, reason: " " }],
  ])("%s 는 400 이고 쓰지 않는다", async (_label, body) => {
    const r = await put(body);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ errors: [{ path: "reason" }] });
    expect(writes()).toEqual([]);
  });

  test("묶음 이름, 바꾸기 전 항목, 저장한 항목, 사유를 남긴다", async () => {
    await put({ reason: REASON, items: ITEMS });

    expect(auditRows()).toEqual([
      expect.objectContaining({
        profile_id: "hq-1",
        actor_email: "hq@t.local",
        action: "update",
        resource_key: "adminRoles",
        target_id: P,
        reason: REASON,
        meta: expect.objectContaining({
          target: "운영 담당",
          before: { items: [{ resourceKey: "members", level: "edit" }] },
          after: { items: ITEMS },
        }),
      }),
    ]);
  });

  test("저장이 실패하면 before 는 남고 after 는 없다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.insertErrors.admin_role_permissions = { message: "boom" };

    await put({ reason: REASON, items: ITEMS });

    const meta = auditRows()[0]?.meta;
    expect(meta).toMatchObject({
      status: 500,
      before: { items: [{ resourceKey: "members", level: "edit" }] },
    });
    expect(meta).not.toHaveProperty("after");
  });
});

describe("계약과 메서드", () => {
  test("PUT 응답이 계약 스키마를 통과하고 no-store 다", async () => {
    const r = await put({ reason: REASON, items: ITEMS });

    expect(savedItemsSchema.safeParse(r.body).success).toBe(true);
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  test("PUT 이 아닌 메서드는 405 이고 Allow 가 PUT 이다", async () => {
    const r = await callRoute(route, { method: "GET", query: { id: P } });

    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("PUT");
  });
});
