// /api/admin/products/order: 이용신청 페이지 노출 순서 창의 읽기와 저장(PRD-ORD.1, PRD-ORD.2).

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  firstQuery,
  problemCode,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const handler = { app, path: "/api/admin/products/order" };

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b1";
const TENANT = "00000000-0000-4000-8000-0000000000c1";

const ok = (data: unknown) => (): Result => ({ data, error: null });

let tables: Record<string, Respond> = {};
let rpcs: Record<string, () => Result> = {};

function setup(level: string | null) {
  const admin = createAdminFake({
    permissions: level ? [{ resource_key: "products", level }] : [],
    tables,
    rpcs,
  });
  kit.admin = admin;
  return admin;
}

beforeEach(() => {
  tables = { products: ok([]) };
  rpcs = { fn_admin_save_product_order: ok(true) };
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const row = (patch: Record<string, unknown>) => ({
  id: A,
  service_key: "goal",
  service_name: "목표관리",
  name: "목표관리 1개월",
  tenant_id: null,
  ...patch,
});

const body = { categories: [{ key: "goal", product_ids: [A, B] }] };
const put = (payload: unknown) =>
  callRoute(handler, { method: "PUT", body: payload });

test("PRD-ORD.1 보이는 상품을 카테고리마다 지금 순서대로 돌려준다", async () => {
  tables.products = ok([
    row({}),
    row({
      id: B,
      service_key: "special",
      service_name: "특별",
      name: "전용",
      tenant_id: TENANT,
    }),
    row({ id: "00000000-0000-4000-8000-0000000000a2", name: "목표관리 3개월" }),
  ]);
  const admin = setup("edit");
  const r = await callRoute(handler);
  expect(r.status).toBe(200);
  expect(r.body).toEqual({
    categories: [
      {
        key: "goal",
        name: "목표관리",
        products: [
          { id: A, name: "목표관리 1개월", tenant_id: null },
          {
            id: "00000000-0000-4000-8000-0000000000a2",
            name: "목표관리 3개월",
            tenant_id: null,
          },
        ],
      },
      {
        key: "special",
        name: "특별",
        products: [{ id: B, name: "전용", tenant_id: TENANT }],
      },
    ],
  });
  const query = firstQuery(admin, "products");
  expect(query?.calls.map((c) => [c.method, ...c.args]).slice(1)).toEqual([
    ["eq", "is_active", true],
    ["eq", "addon_only", false],
    ["order", "service_sort_order", { ascending: true }],
    ["order", "sort_order", { ascending: true }],
    ["order", "created_at", { ascending: true }],
  ]);
});

test("PRD-ORD.2 view 권한은 순서를 읽지도 저장하지도 못한다", async () => {
  const admin = setup("view");
  expect((await callRoute(handler)).status).toBe(403);
  expect((await put(body)).status).toBe(403);
  expect(admin.rpcCalls).toEqual([]);
});

test("PRD-ORD.1 저장은 보낸 목록을 DB 함수에 넘기고 204 다", async () => {
  const admin = setup("edit");
  const r = await put(body);
  expect(r.status).toBe(204);
  expect(admin.rpcCalls).toEqual([
    {
      name: "fn_admin_save_product_order",
      args: { p_categories: body.categories },
    },
  ]);
});

test("PRD-ORD.2 그사이 상품이 바뀌었으면 409 PRODUCT_ORDER_STALE 다", async () => {
  rpcs.fn_admin_save_product_order = ok(false);
  setup("edit");
  const r = await put(body);
  expect(r.status).toBe(409);
  expect(problemCode(r.body)).toBe("PRODUCT_ORDER_STALE");
  expect(r.body).toMatchObject({
    detail: "다른 관리자가 상품을 바꿨어요. 순서 창을 다시 열어 주세요.",
  });
});

test.each([
  [
    "같은 카테고리를 두 번",
    { categories: [body.categories[0], body.categories[0]] },
  ],
  ["같은 상품을 두 번", { categories: [{ key: "goal", product_ids: [A, A] }] }],
  ["상품이 없는 카테고리", { categories: [{ key: "goal", product_ids: [] }] }],
  ["uuid 가 아닌 상품", { categories: [{ key: "goal", product_ids: ["x"] }] }],
])("PRD-ORD.2 %s 보내면 400 이고 저장하지 않는다", async (_label, payload) => {
  const admin = setup("edit");
  expect((await put(payload)).status).toBe(400);
  expect(admin.rpcCalls).toEqual([]);
});

test("PRD-ORD.2 DB 함수가 실패하면 500 이다", async () => {
  rpcs.fn_admin_save_product_order = () => ({
    data: null,
    error: { message: "boom" },
  });
  setup("edit");
  expect((await put(body)).status).toBe(500);
});
