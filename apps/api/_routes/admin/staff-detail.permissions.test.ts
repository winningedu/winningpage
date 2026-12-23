// PUT /api/admin/staff/:profileId/permissions 계약 검증. 개별 권한을 지우고 다시 넣는다(옛 화면과 같다).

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

const route = { app, path: "/api/admin/staff/:profileId/permissions" };

const P = "7f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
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
  callRoute(route, { method: "PUT", body: body, query: { profileId: id } });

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
  kit.state.rows.admin_members = (f) =>
    f.profile_id === P ? { profile_id: P } : null;
  kit.state.rows.admin_resources = (f) =>
    (f.key as string[]).filter((key) => ["members", "tenants"].includes(key))
      .length > 0
      ? (f.key as string[])
          .filter((key) => ["members", "tenants"].includes(key))
          .map((key) => ({ key }))
      : [];
  kit.state.auth.getUserById.mockResolvedValue({
    data: { user: { id: P, email: "kim@t.local" } },
    error: null,
  });
  superAdmin(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PUT /api/admin/staff/:profileId/permissions", () => {
  test("최고 관리자가 아니면 403 이고 쓰지 않는다", async () => {
    superAdmin(false);

    const r = await put({ reason: REASON, items: ITEMS });

    expect(r.status).toBe(403);
    expect(writes()).toEqual([]);
  });

  test("QA 관리자는 쓰기가 막힌다", async () => {
    kit.state.rows.qa_accounts = () => ({ profile_id: "hq-1" });

    const r = await put({ reason: REASON, items: ITEMS });

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "QA_ACCOUNT_READ_ONLY" });
    expect(writes()).toEqual([]);
  });

  test("지운 뒤 profile_id, resource_key, level 만 넣고 저장한 목록을 돌려준다", async () => {
    const r = await put({ reason: REASON, items: ITEMS });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: ITEMS });
    expect(r.body).not.toHaveProperty("ok");
    expect(writes()).toEqual([
      "delete:admin_member_permissions",
      "insert:admin_member_permissions",
    ]);
    expect(kit.state.deletes).toEqual([
      { table: "admin_member_permissions", filters: { profile_id: P } },
    ]);
    expect(permissionInserts()).toEqual([
      {
        table: "admin_member_permissions",
        row: [
          { profile_id: P, resource_key: "members", level: "download" },
          { profile_id: P, resource_key: "tenants", level: "edit" },
        ],
      },
    ]);
  });

  test("빈 목록이면 지우기만 한다", async () => {
    const r = await put({ reason: REASON, items: [] });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
    expect(writes()).toEqual(["delete:admin_member_permissions"]);
  });

  test("없는 관리자는 404 이고 쓰지 않는다", async () => {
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
    ["모르는 키", { reason: REASON, items: ITEMS, profileId: "x" }],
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
      kit.state[bag].admin_member_permissions = { message: "secret 홍길동" };

      const r = await put({ reason: REASON, items: ITEMS });

      expect(r.status).toBe(500);
      expect(JSON.stringify(r.body)).not.toContain("홍길동");
    },
  );
});

describe("PUT /api/admin/staff/:profileId/permissions 접근 기록", () => {
  beforeEach(() => {
    kit.state.rows.profiles = (f) =>
      f.id === P ? { name: "김관리" } : { role: "admin" };
    kit.state.rows.admin_members = (f) =>
      f.profile_id === P
        ? {
            profile_id: P,
            admin_member_permissions: [
              { resource_key: "members", level: "edit" },
            ],
          }
        : null;
    kit.state.auth.getUserById.mockResolvedValue({
      data: { user: { id: P, email: "kim@t.local" } },
      error: null,
    });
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

  test("대상의 그때 이메일과 이름, 바꾸기 전 항목, 저장한 항목, 사유를 남긴다", async () => {
    await put({ reason: REASON, items: ITEMS });

    expect(kit.state.auth.getUserById).toHaveBeenCalledExactlyOnceWith(P);
    expect(auditRows()).toEqual([
      expect.objectContaining({
        profile_id: "hq-1",
        actor_email: "hq@t.local",
        action: "update",
        resource_key: "adminMembers",
        target_id: P,
        reason: REASON,
        meta: expect.objectContaining({
          target: { email: "kim@t.local", name: "김관리" },
          before: { items: [{ resourceKey: "members", level: "edit" }] },
          after: { items: ITEMS },
        }),
      }),
    ]);
  });

  test.each([
    ["조회 오류", { data: { user: null }, error: { message: "secret" } }],
    ["계정 없음", { data: { user: null }, error: null }],
  ])("대상 %s 면 500 이고 쓰지 않는다", async (_label, result) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.auth.getUserById.mockResolvedValue(result);

    const r = await put({ reason: REASON, items: ITEMS });

    expect(r.status).toBe(500);
    expect(writes()).toEqual([]);
  });

  test("저장이 실패하면 before 는 남고 after 는 없다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.insertErrors.admin_member_permissions = { message: "boom" };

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
    const r = await callRoute(route, {
      method: "GET",
      query: { profileId: P },
    });

    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("PUT");
  });
});
