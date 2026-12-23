// 발행 대상(CPN-02#3, CPN-02-1)의 서버 계약. 저장 본문의 대상 칸, 그룹 검색, 쿠폰 한 건의 대상 표시.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  createAdminFake,
  createRecorder,
  firstQuery,
  problemCode,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  user: null as unknown,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: () => kit.user,
}));

import { app } from "#api/_routes/app.js";

const ID = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const U1 = "33333333-3333-4333-8333-333333333333";
const TENANTS = [
  { id: T1, code: "HANA2026", name: "하나은행" },
  { id: T2, code: "WOORI2026", name: "우리은행" },
];

const PAYLOAD = {
  slug: "welcome",
  code: null,
  tenant_id: null,
  title: "가입 환영",
  discount_type: "amount",
  discount_amount: 1000,
  discount_rate: null,
  max_discount_amount: null,
  min_amount: 0,
  is_active: true,
  stackable: false,
  grant_type: "granted",
  grant_on_signup: false,
  valid_from: null,
  valid_until: null,
  max_uses_per_user: 1,
  max_redemptions: null,
};
const NO_TARGET = { target_tenant_ids: null, target_customer_id: null };

let tables: Record<string, Respond> = {};
let userTables: ReturnType<typeof createRecorder>;

const ok =
  (data: unknown): Respond =>
  () => ({ data, error: null });

function setup(level: string | null = "edit") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "coupons", level }] : [],
    tables,
  });
  userTables = createRecorder({ tenants: ok(TENANTS) }, {});
  kit.user = { from: userTables.from };
  return kit.admin as ReturnType<typeof createAdminFake>;
}

beforeEach(() => {
  tables = { coupons: ok({ id: ID }) };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const create = (body: Record<string, unknown>) =>
  callRoute(
    { app, path: "/api/admin/coupons" },
    {
      method: "POST",
      body,
      headers: { "idempotency-key": crypto.randomUUID() },
    },
  );

describe("저장 본문의 발행 대상", () => {
  test.each([
    ["전체 고객", { target_type: "all", ...NO_TARGET }],
    [
      "특정 그룹(여러 곳)",
      {
        target_type: "group",
        target_tenant_ids: [T1, T2],
        target_customer_id: null,
      },
    ],
    [
      "특정 고객(한 명)",
      {
        target_type: "customer",
        target_tenant_ids: null,
        target_customer_id: U1,
      },
    ],
  ])("%s 은 대상 칸을 그대로 저장한다", async (_label, target) => {
    const admin = setup();
    const r = await create({ ...PAYLOAD, ...target });
    expect(r.status).toBe(201);
    expect(argsOf(firstQuery(admin, "coupons"), "insert")).toEqual([
      { ...PAYLOAD, ...target },
    ]);
  });

  test.each([
    [
      "그룹 없는 특정 그룹",
      { target_type: "group", ...NO_TARGET, target_tenant_ids: [] },
    ],
    ["고객 없는 특정 고객", { target_type: "customer", ...NO_TARGET }],
    [
      "전체 고객에 실린 고객",
      { target_type: "all", target_tenant_ids: null, target_customer_id: U1 },
    ],
    [
      "전체 고객에 실린 그룹",
      { target_type: "all", target_tenant_ids: [T1], target_customer_id: null },
    ],
    [
      "조건형 쿠폰의 대상",
      {
        target_type: "all",
        ...NO_TARGET,
        grant_type: "auto",
        max_uses_per_user: null,
      },
    ],
    [
      "가입 발급 쿠폰의 대상",
      { target_type: "all", ...NO_TARGET, grant_on_signup: true },
    ],
  ])("%s 은 400 이고 저장하지 않는다", async (_label, target) => {
    const admin = setup();
    const r = await create({ ...PAYLOAD, ...target });
    expect(r.status).toBe(400);
    expect(admin.queries.filter((q) => q.table === "coupons")).toHaveLength(0);
  });

  test("저장하는 사이 없어진 대상은 422 COUPON_TARGET_NOT_FOUND 다", async () => {
    tables.coupons = () => ({ data: null, error: { code: "23503" } });
    setup();
    const r = await create({ ...PAYLOAD, target_type: "all", ...NO_TARGET });
    expect(r.status).toBe(422);
    expect(problemCode(r.body)).toBe("COUPON_TARGET_NOT_FOUND");
  });
});

describe("GET /api/admin/coupons/group-search", () => {
  const search = (q: string) =>
    callRoute(
      { app, path: "/api/admin/coupons/group-search" },
      { query: { q } },
    );

  test("소속코드나 기관 이름이 맞는 곳을 20곳까지 돌려준다", async () => {
    setup();
    const r = await search("HAN%");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: TENANTS });
    const query = firstQuery(userTables, "tenants");
    expect(argsOf(query, "select")).toEqual(["id, code, name"]);
    expect(argsOf(query, "or")).toEqual([
      "code.ilike.%HAN\\%%,name.ilike.%HAN\\%%",
    ]);
    expect(argsOf(query, "limit")).toEqual([20]);
  });

  test("view 권한으로는 403 이다", async () => {
    setup("view");
    const r = await search("HAN");
    expect(r.status).toBe(403);
    expect(userTables.queries).toHaveLength(0);
  });
});

describe("GET /api/admin/coupons/:id 의 발행 대상", () => {
  const get = () =>
    callRoute({ app, path: "/api/admin/coupons/:id" }, { query: { id: ID } });

  test("특정 그룹은 고른 곳의 소속코드와 이름을 함께 돌려준다", async () => {
    tables.coupons = ok({
      id: ID,
      target_type: "group",
      target_tenant_ids: [T1, T2],
    });
    setup("view");
    const r = await get();
    expect(r.body).toEqual({
      id: ID,
      target_type: "group",
      target_tenant_ids: [T1, T2],
      target_groups: TENANTS,
    });
    expect(argsOf(firstQuery(userTables, "tenants"), "in")).toEqual([
      "id",
      [T1, T2],
    ]);
  });

  test("특정 고객은 이름과 가린 전화번호를 함께 돌려준다", async () => {
    tables.coupons = ok({ id: ID, target_type: "customer" });
    tables.coupon_target_users = ok({ user_id: U1 });
    tables.profiles = ok({ id: U1, name: "QA학생", phone: "010-1111-0000" });
    const admin = setup("view");
    const r = await get();
    expect(r.body).toEqual({
      id: ID,
      target_type: "customer",
      target_customer: { id: U1, name: "QA학생", phone: "010-****-0000" },
    });
    expect(argsOf(firstQuery(admin, "coupon_target_users"), "eq")).toEqual([
      "coupon_id",
      ID,
    ]);
  });
});
