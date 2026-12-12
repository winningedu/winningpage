// /api/admin/products 계약 검증. GET 은 상품과 카테고리를 합쳐 돌려주고, 카테고리 추가, 설명 수정, 상품 추천 배지 수정을 한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  createAdminFake,
  firstQuery,
  problemCode,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const handler = { app, path: "/api/admin/products" };

const PRODUCT_ID = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";

const row = (patch: Record<string, unknown> = {}) => ({
  id: PRODUCT_ID,
  service_key: "goal",
  service_name: "목표관리",
  service_desc: "목표를 관리해요",
  name: "목표관리 1개월",
  list_price: 10000,
  price: 9000,
  is_recommended: false,
  is_active: true,
  is_orderable: true,
  created_at: "2026-12-01T00:00:00Z",
  service_sort_order: 1,
  sort_order: 1,
  badge: null,
  display_starts_on: null,
  display_ends_on: null,
  duration_months: 1,
  session_quota: null,
  validity_days: null,
  base_monthly_price: null,
  program_key: "target",
  tenant_id: null,
  ...patch,
});

const ok =
  (data: unknown): Respond =>
  () => ({ data, error: null });
const fail =
  (error: unknown = { message: "boom" }): Respond =>
  () => ({ data: null, error });

let tables: Record<string, Respond> = {};

function setup(level: string | null = "view") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "products", level }] : [],
    tables,
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

beforeEach(() => {
  tables = {
    products: ok([row()]),
    bundle_items: ok([]),
    product_categories: ok([]),
  };
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/products", () => {
  test("view 권한이면 카테고리와 상품을 한 객체로 돌려준다", async () => {
    setup();
    const r = await callRoute(handler);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      categories: [
        { key: "goal", name: "목표관리", description: "목표를 관리해요" },
      ],
      items: [
        {
          id: PRODUCT_ID,
          service_key: "goal",
          service_name: "목표관리",
          name: "목표관리 1개월",
          list_price: 10000,
          price: 9000,
          is_recommended: false,
          is_active: true,
          is_orderable: true,
          created_at: "2026-12-01T00:00:00Z",
          badge: null,
          display_starts_on: null,
          display_ends_on: null,
          duration_months: 1,
          session_quota: null,
          validity_days: null,
          base_monthly_price: null,
          program_key: "target",
          tenant_id: null,
          is_bundle: false,
          components: [],
        },
      ],
    });
  });

  test("같은 service_key 는 카테고리 하나이고 상품이 없는 새 카테고리가 그 뒤에 붙는다", async () => {
    tables.products = ok([
      row(),
      row({ id: "p2", name: "목표관리 3개월", service_desc: "다른 설명" }),
      row({
        id: "p3",
        service_key: "growth",
        service_name: "성장설계",
        service_desc: null,
      }),
    ]);
    tables.product_categories = ok([
      { key: "growth", name: "성장설계 중복행", description: "무시" },
      { key: "new-1", name: "새 카테고리", description: null },
    ]);
    setup();
    const r = await callRoute(handler);
    expect((r.body as { categories: unknown }).categories).toEqual([
      { key: "goal", name: "목표관리", description: "목표를 관리해요" },
      { key: "growth", name: "성장설계", description: null },
      { key: "new-1", name: "새 카테고리", description: null },
    ]);
  });

  // PRD-03#2.2: 수정 화면이 저장된 값을 채워 열려면 목록 응답에 저장된 값이 모두 있어야 한다.
  test("수정 화면이 채울 저장 값을 상품마다 읽어 돌려준다", async () => {
    const saved = {
      badge: "10% 할인",
      display_starts_on: "2026-12-01",
      display_ends_on: "2026-12-31",
      duration_months: 3,
      session_quota: 6,
      validity_days: null,
      base_monthly_price: 30000,
    };
    tables.products = ok([row(saved)]);
    const admin = setup();
    const r = await callRoute(handler);
    expect((r.body as { items: object[] }).items[0]).toMatchObject(saved);
    const columns = String(
      argsOf(firstQuery(admin, "products"), "select")?.[0],
    );
    for (const column of Object.keys(saved)) {
      expect(columns).toContain(column);
    }
  });

  test("묶음 상품은 is_bundle 이 true 다", async () => {
    tables.bundle_items = ok([{ product_id: PRODUCT_ID }]);
    setup();
    const r = await callRoute(handler);
    expect(
      (r.body as { items: { is_bundle: boolean }[] }).items[0]?.is_bundle,
    ).toBe(true);
  });

  // PRD-01#9.2: 목록 이름과 수정 화면은 구성 상품 id 를 고른 순서대로 읽는다.
  test("묶음 상품은 구성을 고른 순서대로 싣는다", async () => {
    const component = {
      program_key: "diagnose",
      component_product_id: "p-diagnose",
      duration_months: null,
      session_quota: 1,
      list_price: 10000,
    };
    tables.bundle_items = ok([{ product_id: PRODUCT_ID, ...component }]);
    const admin = setup();
    const r = await callRoute(handler);
    expect(
      (r.body as { items: { components: unknown }[] }).items[0]?.components,
    ).toEqual([component]);
    expect(
      firstQuery(admin, "bundle_items")
        .calls.filter((call) => call.method === "order")
        .map((call) => call.args),
    ).toEqual([
      ["sort_order", { ascending: true }],
      ["program_key", { ascending: true }],
    ]);
  });

  test("상품은 서비스 순서, 상품 순서, 등록일 순으로 읽고 카테고리는 등록일 순으로 읽는다", async () => {
    const admin = setup();
    await callRoute(handler);
    const query = firstQuery(admin, "products");
    expect(
      query.calls.filter((call) => call.method === "order").map((c) => c.args),
    ).toEqual([
      ["service_sort_order", { ascending: true }],
      ["sort_order", { ascending: true }],
      ["created_at", { ascending: true }],
    ]);
    expect(argsOf(firstQuery(admin, "product_categories"), "order")).toEqual([
      "created_at",
      { ascending: true },
    ]);
  });

  test.each(["products", "bundle_items", "product_categories"])(
    "%s 읽기가 실패하면 500 INTERNAL_ERROR 다",
    async (table) => {
      tables[table] = fail();
      setup();
      const r = await callRoute(handler);
      expect(r.status).toBe(500);
      expect(problemCode(r.body)).toBe("INTERNAL_ERROR");
    },
  );

  test("DELETE 는 405 이고 아무것도 읽지 않는다", async () => {
    const admin = setup("edit");
    const r = await callRoute(handler, { method: "DELETE" });
    expect(r.status).toBe(405);
    expect(admin.queries).toEqual([]);
  });

  test("권한 행이 없으면 403 FORBIDDEN 이다", async () => {
    setup(null);
    const r = await callRoute(handler);
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
  });
});

describe("POST /api/admin/products/categories", () => {
  const url = { app, path: "/api/admin/products/categories" };
  const post = (body: unknown) => callRoute(url, { method: "POST", body });
  const created = (patch: Record<string, unknown> = {}) => ({
    key: "k1",
    name: "새 카테고리",
    description: null,
    ...patch,
  });
  // 중복 확인 읽기와 insert 가 같은 표를 쓰므로 호출에 insert 가 있는지로 답을 가른다.
  const categoriesTable =
    (existing: unknown[], inserted: Respond = ok(created())): Respond =>
    (query) =>
      argsOf(query, "insert")
        ? inserted(query)
        : { data: existing, error: null };

  test("view 권한으로는 403 FORBIDDEN 이고 쓰지 않는다", async () => {
    const admin = setup("view");
    const r = await post({ name: "새 카테고리" });
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "product_categories",
    );
  });

  test("edit 권한이면 201 과 새 카테고리를 돌려주고 uuid 키로 저장한다", async () => {
    tables.products = ok([]);
    tables.product_categories = categoriesTable(
      [],
      ok(created({ description: "설명" })),
    );
    const admin = setup("edit");
    const r = await post({ name: " 새 카테고리 ", description: " 설명 " });
    expect(r.status).toBe(201);
    expect(r.body).toEqual(created({ description: "설명" }));
    const insert = admin.queries
      .filter((q) => q.table === "product_categories")
      .map((q) => argsOf(q, "insert")?.[0])
      .find(Boolean);
    expect(insert).toEqual({
      key: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      ),
      name: "새 카테고리",
      description: "설명",
    });
  });

  test("상품의 service_name 과 같은 이름이면 409 PRODUCT_CATEGORY_DUPLICATE 이고 쓰지 않는다", async () => {
    tables.products = ok([{ service_name: "목표관리" }]);
    tables.product_categories = categoriesTable([]);
    const admin = setup("edit");
    const r = await post({ name: " 목표관리 " });
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("PRODUCT_CATEGORY_DUPLICATE");
    expect(admin.queries.some((q) => argsOf(q, "insert") !== undefined)).toBe(
      false,
    );
    expect(argsOf(firstQuery(admin, "products"), "eq")).toEqual([
      "service_name",
      "목표관리",
    ]);
  });

  test("product_categories 의 이름과 같으면 409 PRODUCT_CATEGORY_DUPLICATE 이고 쓰지 않는다", async () => {
    tables.products = ok([]);
    tables.product_categories = categoriesTable([{ key: "k0" }]);
    const admin = setup("edit");
    const r = await post({ name: "새 카테고리" });
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("PRODUCT_CATEGORY_DUPLICATE");
    expect(admin.queries.some((q) => argsOf(q, "insert") !== undefined)).toBe(
      false,
    );
  });

  test("동시에 같은 이름이 들어와 insert 가 23505 로 막혀도 409 PRODUCT_CATEGORY_DUPLICATE 다", async () => {
    tables.products = ok([]);
    tables.product_categories = categoriesTable(
      [],
      fail({ code: "23505", message: "dup" }),
    );
    setup("edit");
    const r = await post({ name: "새 카테고리" });
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("PRODUCT_CATEGORY_DUPLICATE");
  });

  test("insert 가 그 밖의 오류로 실패하면 500 INTERNAL_ERROR 다", async () => {
    tables.products = ok([]);
    tables.product_categories = categoriesTable([], fail());
    setup("edit");
    const r = await post({ name: "새 카테고리" });
    expect(r.status).toBe(500);
    expect(problemCode(r.body)).toBe("INTERNAL_ERROR");
  });

  test.each([
    ["빈 이름", { name: "  " }],
    ["51자 이름", { name: "가".repeat(51) }],
    ["이름 없음", {}],
    ["501자 설명", { name: "a", description: "가".repeat(501) }],
  ])("%s 이면 400 VALIDATION_FAILED 이고 쓰지 않는다", async (_label, body) => {
    const admin = setup("edit");
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "product_categories",
    );
  });

  test("GET 은 405 이고 Allow 는 POST 다", async () => {
    setup("edit");
    const r = await callRoute(url, { method: "GET" });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toContain("POST");
  });
});

describe("PATCH /api/admin/products/categories/:key", () => {
  const url = { app, path: "/api/admin/products/categories/:key" };
  const patch = (body: unknown = { description: " 새 설명 " }, key = "goal") =>
    callRoute(url, { method: "PATCH", body, query: { key } });

  test("view 권한으로는 403 FORBIDDEN 이고 쓰지 않는다", async () => {
    const admin = setup("view");
    const r = await patch();
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.map((q) => q.table)).not.toContain("products");
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "product_categories",
    );
  });

  test("상품 카테고리와 새 카테고리 표 두 곳에 같은 설명을 쓰고 이름은 건드리지 않는다", async () => {
    tables.products = ok([{ service_name: "목표관리" }]);
    tables.product_categories = ok([]);
    const admin = setup("edit");
    const r = await patch();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      key: "goal",
      name: "목표관리",
      description: "새 설명",
    });
    const productsQuery = firstQuery(admin, "products");
    expect(argsOf(productsQuery, "update")).toEqual([
      { service_desc: "새 설명" },
    ]);
    expect(argsOf(productsQuery, "eq")).toEqual(["service_key", "goal"]);
    const categoryQuery = firstQuery(admin, "product_categories");
    expect(argsOf(categoryQuery, "update")).toEqual([
      { description: "새 설명" },
    ]);
    expect(argsOf(categoryQuery, "eq")).toEqual(["key", "goal"]);
  });

  test("새 카테고리 표에만 있으면 그 이름을 돌려준다", async () => {
    tables.products = ok([]);
    tables.product_categories = ok([{ name: "새 카테고리" }]);
    setup("edit");
    const r = await patch({ description: "" }, "k1");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      key: "k1",
      name: "새 카테고리",
      description: null,
    });
  });

  test("두 표 어디에도 없으면 404 NOT_FOUND 다", async () => {
    tables.products = ok([]);
    tables.product_categories = ok([]);
    setup("edit");
    const r = await patch();
    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("NOT_FOUND");
  });

  test.each(["products", "product_categories"])(
    "%s 쓰기가 실패하면 500 INTERNAL_ERROR 다",
    async (table) => {
      tables.products = ok([{ service_name: "목표관리" }]);
      tables.product_categories = ok([]);
      tables[table] = fail();
      setup("edit");
      const r = await patch();
      expect(r.status).toBe(500);
      expect(problemCode(r.body)).toBe("INTERNAL_ERROR");
    },
  );

  test("501자 설명은 400 VALIDATION_FAILED 이고 쓰지 않는다", async () => {
    const admin = setup("edit");
    const r = await patch({ description: "가".repeat(501) });
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(admin.queries.map((q) => q.table)).not.toContain("products");
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "product_categories",
    );
  });

  test("POST 는 405 이고 Allow 는 PATCH 다", async () => {
    setup("edit");
    const r = await callRoute(url, {
      method: "POST",
      body: {},
      query: { key: "goal" },
    });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toContain("PATCH");
  });
});

describe("PATCH /api/admin/products/:id", () => {
  const url = { app, path: "/api/admin/products/:id" };
  // 수정 화면이 보내는 본문. pricing, terms 가 null 이면 저장된 값을 그대로 둔다.
  const edited = (change: Record<string, unknown> = {}) => ({
    name: "목표관리 1개월",
    summary: null,
    status: "selling",
    is_recommended: true,
    display_starts_on: null,
    display_ends_on: null,
    base_monthly_price: 10000,
    pricing: null,
    terms: null,
    ...change,
  });
  const patch = (body: unknown = edited(), id = PRODUCT_ID) =>
    callRoute(url, { method: "PATCH", body, query: { id } });
  const writes = (admin: ReturnType<typeof setup>) =>
    admin.queries.flatMap((q) =>
      ["insert", "update", "upsert", "delete"].flatMap((method) => {
        const args = argsOf(q, method);
        return args ? [{ table: q.table, method, value: args[0] }] : [];
      }),
    );

  // PRD-03#4.2: 팔린 상품을 고쳐도 주문과 이용권(산 때의 조건)은 건드리지 않는다.
  test("고친 값은 products 한 행에만 쓰고 보내지 않은 가격과 이용 조건은 두어 둔다", async () => {
    tables.products = ok(row());
    const admin = setup("edit");
    const r = await patch(
      edited({
        name: "목표관리 새 이름",
        summary: "  10% 할인 ",
        status: "hidden",
        is_recommended: false,
        display_starts_on: "2026-12-01",
        display_ends_on: "2026-12-31",
      }),
    );
    expect(r.status).toBe(200);
    expect(writes(admin)).toEqual([
      {
        table: "products",
        method: "update",
        value: {
          name: "목표관리 새 이름",
          badge: "10% 할인",
          is_active: false,
          is_orderable: false,
          is_recommended: false,
          display_starts_on: "2026-12-01",
          display_ends_on: "2026-12-31",
          base_monthly_price: 10000,
        },
      },
    ]);
  });

  // PRD-ORD.1: 숨김에서 돌아온 상품은 그 카테고리 맨 뒤다. 숨김 동안의 옛 순서는 쓰지 않는다.
  const hiddenRow: Respond = (query) =>
    argsOf(query, "order")
      ? { data: [{ sort_order: 7 }], error: null }
      : { data: row({ is_active: false }), error: null };

  test.each(["selling", "payment_closed"])(
    "PRD-ORD.1 숨김에서 %s 로 돌아온 상품은 그 카테고리 맨 뒤에 선다",
    async (status) => {
      tables.products = hiddenRow;
      const admin = setup("edit");
      const r = await patch(edited({ status }));
      expect(r.status).toBe(200);
      expect(writes(admin)[0]?.value).toMatchObject({ sort_order: 8 });
    },
  );

  test("PRD-ORD.1 숨긴 채 고치거나 보이는 상품을 고치면 순서를 쓰지 않는다", async () => {
    tables.products = hiddenRow;
    const hidden = setup("edit");
    await patch(edited({ status: "hidden" }));
    expect(writes(hidden)[0]?.value).not.toHaveProperty("sort_order");

    tables.products = ok(row());
    const shown = setup("edit");
    await patch(edited({ status: "payment_closed" }));
    expect(writes(shown)[0]?.value).not.toHaveProperty("sort_order");
  });

  test("view 권한으로는 403 FORBIDDEN 이고 쓰지 않는다", async () => {
    const admin = setup("view");
    const r = await patch();
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.map((q) => q.table)).not.toContain("products");
  });

  test.each([
    [
      "할인한 기간제",
      {
        pricing: { list_price: 75000, discount_rate: 10 },
        terms: { validity: { unit: "month", value: 3 }, session_quota: null },
        base_monthly_price: 25000,
      },
      {
        list_price: 75000,
        price: 67500,
        duration_months: 3,
        session_quota: null,
        validity_days: null,
        base_monthly_price: 25000,
      },
    ],
    [
      "할인 없는 횟수 이용권",
      {
        base_monthly_price: null,
        pricing: { list_price: 18000, discount_rate: null },
        terms: { validity: { unit: "day", value: 30 }, session_quota: 5 },
      },
      {
        list_price: 18000,
        price: 18000,
        duration_months: null,
        session_quota: 5,
        validity_days: 30,
        base_monthly_price: null,
      },
    ],
  ])(
    "%s 로 가격과 이용 조건을 고치면 판매가를 서버가 계산해 저장한다",
    async (_label, change, saved) => {
      tables.products = ok(row());
      const admin = setup("edit");
      const r = await patch(edited(change));
      expect(r.status).toBe(200);
      expect(writes(admin)).toHaveLength(1);
      expect(writes(admin)[0]?.value).toMatchObject(saved);
    },
  );

  const monthlyTerms = {
    validity: { unit: "month", value: 3 },
    session_quota: null,
  };
  const discounted = { list_price: 75000, discount_rate: 10 };

  // PRD-02#11.3: 장기이용 할인 상품(월 입력 + 할인)은 기준 월 정가를 반드시 가진다.
  test.each([
    [
      "새로 보낸 값이 장기이용 할인이면",
      row(),
      { pricing: discounted, terms: monthlyTerms },
    ],
    ["저장된 값이 장기이용 할인이면", row(), {}],
    [
      "저장된 월 입력 상품에 할인을 걸면",
      row({ price: 10000 }),
      { pricing: discounted },
    ],
    [
      "저장된 할인 상품을 월 입력으로 바꾸면",
      row({ duration_months: null, session_quota: 5, validity_days: 30 }),
      { terms: monthlyTerms },
    ],
  ])(
    "%s 기준 월 정가 없이는 400 이고 쓰지 않는다",
    async (_l, stored, change) => {
      tables.products = ok(stored);
      const admin = setup("edit");
      const r = await patch(edited({ base_monthly_price: null, ...change }));
      expect(r.status).toBe(400);
      expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
      expect(r.body).toMatchObject({
        errors: [expect.objectContaining({ path: "base_monthly_price" })],
      });
      expect(writes(admin)).toEqual([]);
    },
  );

  test.each([
    ["할인이 없는 저장 값", row({ price: 10000 }), {}],
    [
      "횟수 이용권으로 바꾸는 요청",
      row(),
      {
        terms: { validity: { unit: "day", value: 30 }, session_quota: 5 },
      },
    ],
  ])(
    "%s 은 기준 월 정가를 보내도 비워 저장한다",
    async (_l, stored, change) => {
      tables.products = ok(stored);
      const admin = setup("edit");
      const r = await patch(edited({ ...change, base_monthly_price: 25000 }));
      expect(r.status).toBe(200);
      expect(writes(admin)[0]?.value).toMatchObject({
        base_monthly_price: null,
      });
    },
  );

  // program_key 가 없는 상품을 팔면 결제해도 이용권이 나가지 않는다(등록과 같은 규칙).
  test("서비스가 정해지지 않은 상품을 판매 중으로 바꾸면 409 이고 쓰지 않는다", async () => {
    tables.products = ok(row({ program_key: null, is_orderable: false }));
    const admin = setup("edit");
    const r = await patch();
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("PRODUCT_PROGRAM_UNKNOWN");
    expect(writes(admin)).toEqual([]);
    const columns = String(
      argsOf(firstQuery(admin, "products"), "select")?.[0],
    );
    expect(columns).toContain("program_key");
  });

  test.each([
    [
      "이미 판매 중이던 상품은 서비스 값이 없어도",
      { program_key: null },
      "selling",
    ],
    [
      "서비스 값이 없어도 결제 마감으로 두면",
      { program_key: null, is_orderable: false },
      "payment_closed",
    ],
    [
      "서비스 값이 있는 상품은 판매 중으로 바꿔도",
      { is_active: false },
      "selling",
    ],
  ])("%s 저장한다", async (_label, stored, status) => {
    tables.products = ok(row(stored));
    const admin = setup("edit");
    const r = await patch(edited({ status }));
    expect(r.status).toBe(200);
    expect(writes(admin)).toHaveLength(1);
  });

  test("추천 배지를 바꾸고 고친 상품을 돌려준다", async () => {
    tables.products = ok(row({ is_recommended: true }));
    const admin = setup("edit");
    const r = await patch();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      id: PRODUCT_ID,
      is_recommended: true,
      is_bundle: false,
    });
    expect(r.body).not.toHaveProperty("service_desc");
    expect(writes(admin)[0]?.value).toMatchObject({ is_recommended: true });
    for (const query of admin.queries.filter((q) => q.table === "products")) {
      expect(argsOf(query, "eq")).toEqual(["id", PRODUCT_ID]);
    }
  });

  // 묶음 상품에 단일 상품의 이용 조건을 쓰면 패키지 구성이 깨진다.
  test("묶음 상품은 단일 상품 수정으로 고치지 않고 404 다", async () => {
    tables.bundle_items = ok([{ product_id: PRODUCT_ID }]);
    const admin = setup("edit");
    const r = await patch();
    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("NOT_FOUND");
    expect(writes(admin)).toEqual([]);
    const query = firstQuery(admin, "bundle_items");
    expect(argsOf(query, "eq")).toEqual(["product_id", PRODUCT_ID]);
  });

  test("없는 상품이면 404 NOT_FOUND 다", async () => {
    tables.products = ok(null);
    setup("edit");
    const r = await patch();
    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("NOT_FOUND");
  });

  test.each(["products", "bundle_items"])(
    "%s 읽기나 쓰기가 실패하면 500 INTERNAL_ERROR 다",
    async (table) => {
      tables.products = ok(row());
      tables.bundle_items = ok([]);
      tables[table] = fail();
      setup("edit");
      const r = await patch();
      expect(r.status).toBe(500);
      expect(problemCode(r.body)).toBe("INTERNAL_ERROR");
    },
  );

  test.each([
    ["불리언이 아닌 값", edited({ is_recommended: "yes" })],
    ["빈 본문", {}],
    ["상태가 없는 본문", edited({ status: undefined })],
    ["빈 상품명", edited({ name: " " })],
  ])("%s 이면 400 VALIDATION_FAILED 이고 쓰지 않는다", async (_l, body) => {
    const admin = setup("edit");
    const r = await patch(body);
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(admin.queries.map((q) => q.table)).not.toContain("products");
  });

  // PRD-03#2.1: 칸이 등록 화면과 같으므로 같은 규칙으로 거른다.
  test.each([
    [
      "월 값이 빈 유효기간",
      { terms: { validity: { unit: "month", value: null }, session_quota: 5 } },
    ],
    [
      "횟수 없는 일자 유효기간",
      { terms: { validity: { unit: "day", value: 30 }, session_quota: null } },
    ],
    [
      "일수가 30이 아닌 횟수 상품",
      { terms: { validity: { unit: "day", value: 45 }, session_quota: 5 } },
    ],
    ["시작 일자만 있는 노출 기간", { display_starts_on: "2026-12-01" }],
    [
      "마감이 시작보다 이른 노출 기간",
      { display_starts_on: "2026-12-31", display_ends_on: "2026-12-01" },
    ],
    [
      "판매가가 199원이 되는 할인율",
      { pricing: { list_price: 19999, discount_rate: 99 } },
    ],
  ])("%s 는 400 이고 쓰지 않는다", async (_label, change) => {
    const admin = setup("edit");
    const r = await patch(edited(change));
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(writes(admin)).toEqual([]);
  });

  test("uuid 가 아닌 id 는 400 VALIDATION_FAILED 이다", async () => {
    setup("edit");
    const r = await patch(edited(), "x");
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
  });

  test("POST 는 405 이고 Allow 는 PATCH 다", async () => {
    setup("edit");
    const r = await callRoute(url, {
      method: "POST",
      body: {},
      query: { id: PRODUCT_ID },
    });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toContain("PATCH");
  });
});

describe("POST /api/admin/products", () => {
  const NEW_ID = "3a7b0e52-9d1f-4c3a-8b6e-2f4d9c1a7e55";
  const body = (patch: Record<string, unknown> = {}) => ({
    id: NEW_ID,
    category_key: "goal",
    name: "[이용권] 위닝 학습진단",
    list_price: 18000,
    discount_rate: null,
    status: "selling",
    validity: { unit: "month", value: 1 },
    session_quota: null,
    ...patch,
  });
  const post = (payload: unknown) =>
    callRoute(handler, { method: "POST", body: payload });
  const sibling = {
    service_name: "목표관리",
    service_desc: "목표를 관리해요",
    service_sort_order: 3,
    sort_order: 2,
    program_key: "target",
  };
  // 카테고리 읽기와 insert 가 같은 표를 쓰므로 호출에 insert 가 있는지로 답을 가른다.
  const productsTable =
    (existing: unknown[] = [sibling], inserted?: Respond): Respond =>
    (query) => {
      const insert = argsOf(query, "insert")?.[0] as object | undefined;
      if (!insert) return { data: existing, error: null };
      if (inserted) return inserted(query);
      return {
        data: { ...insert, created_at: "2026-12-11T00:00:00Z" },
        error: null,
      };
    };
  const insertedRow = (admin: ReturnType<typeof setup>) =>
    admin.queries
      .map((q) => argsOf(q, "insert")?.[0] as Record<string, unknown>)
      .find(Boolean);

  test("view 권한으로는 403 FORBIDDEN 이고 쓰지 않는다", async () => {
    tables.products = productsTable();
    const admin = setup("view");
    const r = await post(body());
    expect(r.status).toBe(403);
    expect(insertedRow(admin)).toBeUndefined();
  });

  test("edit 권한이면 카테고리의 서비스 값을 붙여 판매 중 상품을 만들고 201 이다", async () => {
    tables.products = productsTable();
    const admin = setup("edit");
    const r = await post(body());
    expect(r.status).toBe(201);
    expect(insertedRow(admin)).toMatchObject({
      id: NEW_ID,
      slug: NEW_ID,
      service_key: "goal",
      service_name: "목표관리",
      service_desc: "목표를 관리해요",
      service_sort_order: 3,
      program_key: "target",
      name: "[이용권] 위닝 학습진단",
      list_price: 18000,
      price: 18000,
      is_active: true,
      is_orderable: true,
    });
    expect(r.body).toMatchObject({
      id: NEW_ID,
      name: "[이용권] 위닝 학습진단",
      is_bundle: false,
    });
  });

  test.each([
    ["상품이 아직 없는 카테고리", []],
    [
      "상품에 program_key 가 없는 카테고리",
      [{ ...sibling, program_key: null }],
    ],
    [
      "program_key 가 둘로 갈리는 카테고리",
      [sibling, { ...sibling, program_key: "inquiry" }],
    ],
  ])(
    "%s 는 판매 중으로 등록하면 결제해도 이용권이 나가지 않으므로 409 이고 쓰지 않는다",
    async (_label, existing) => {
      tables.products = productsTable(existing);
      tables.product_categories = ok([
        { name: "새 카테고리", description: null },
      ]);
      const admin = setup("edit");
      const r = await post(body());
      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("PRODUCT_PROGRAM_UNKNOWN");
      expect(insertedRow(admin)).toBeUndefined();
    },
  );

  test("같은 카테고리의 program_key 없는 상품(묶음)은 건너뛰고 있는 값을 쓴다", async () => {
    tables.products = productsTable([
      { ...sibling, program_key: null },
      sibling,
    ]);
    const admin = setup("edit");
    const r = await post(body());
    expect(r.status).toBe(201);
    expect(insertedRow(admin)).toMatchObject({ program_key: "target" });
  });

  test("상품이 아직 없는 새 카테고리는 product_categories 의 이름과 설명을 쓴다", async () => {
    tables.products = productsTable([]);
    tables.product_categories = ok([
      { name: "새 카테고리", description: null },
    ]);
    const admin = setup("edit");
    const r = await post(
      body({ category_key: "k1", status: "payment_closed" }),
    );
    expect(r.status).toBe(201);
    expect(insertedRow(admin)).toMatchObject({
      service_key: "k1",
      service_name: "새 카테고리",
      service_desc: null,
    });
  });

  // PRD-ORD.1: 새 상품은 숨김과 추가 이용권을 포함한 그 카테고리 맨 뒤다.
  test("PRD-ORD.1 새 상품은 그 카테고리 모든 상품의 가장 큰 순서 다음에 선다", async () => {
    tables.products = productsTable([
      sibling,
      { ...sibling, sort_order: 90 },
      { ...sibling, sort_order: 7 },
    ]);
    const admin = setup("edit");
    const r = await post(body());
    expect(r.status).toBe(201);
    expect(insertedRow(admin)).toMatchObject({
      service_sort_order: 3,
      sort_order: 91,
    });
  });

  test("PRD-ORD.1 새 카테고리의 첫 상품은 카테고리 순서 맨 뒤에 선다", async () => {
    tables.products = (query) => {
      const insert = argsOf(query, "insert")?.[0] as object | undefined;
      if (insert) {
        return {
          data: { ...insert, created_at: "2026-12-11T00:00:00Z" },
          error: null,
        };
      }
      return argsOf(query, "order")?.[0] === "service_sort_order"
        ? { data: [{ service_sort_order: 8 }], error: null }
        : { data: [], error: null };
    };
    tables.product_categories = ok([
      { name: "새 카테고리", description: null },
    ]);
    const admin = setup("edit");
    const r = await post(
      body({ category_key: "k1", status: "payment_closed" }),
    );
    expect(r.status).toBe(201);
    expect(insertedRow(admin)).toMatchObject({
      service_sort_order: 9,
      sort_order: 1,
    });
  });

  test("없는 카테고리면 404 이고 쓰지 않는다", async () => {
    tables.products = productsTable([]);
    const admin = setup("edit");
    const r = await post(body({ category_key: "none" }));
    expect(r.status).toBe(404);
    expect(insertedRow(admin)).toBeUndefined();
  });

  test.each(["category_key", "name", "list_price"])(
    "필수값 %s 가 없으면 400 이고 쓰지 않는다",
    async (field) => {
      tables.products = productsTable();
      const admin = setup("edit");
      const r = await post(body({ [field]: undefined }));
      expect(r.status).toBe(400);
      expect(insertedRow(admin)).toBeUndefined();
    },
  );

  // 같은 id 의 행이 이미 있는 상태. insert 는 UNIQUE 위반이고 id 로 읽으면 그 행이 나온다.
  const alreadyMade =
    (made: Record<string, unknown>): Respond =>
    (query) => {
      if (argsOf(query, "insert")) {
        return { data: null, error: { code: "23505" } };
      }
      if (argsOf(query, "eq")?.[0] === "id") {
        return { data: made, error: null };
      }
      return { data: [sibling], error: null };
    };
  const made = row({
    id: NEW_ID,
    name: "[이용권] 위닝 학습진단",
    list_price: 18000,
    price: 18000,
    badge: null,
    display_starts_on: null,
    display_ends_on: null,
    duration_months: 1,
    session_quota: null,
    validity_days: null,
    base_monthly_price: null,
  });

  test("같은 id 로 같은 내용을 다시 보내면 만들어 둔 상품을 201 로 돌려준다", async () => {
    tables.products = alreadyMade(made);
    setup("edit");
    const r = await post(body());
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ id: NEW_ID, price: 18000 });
  });

  test.each([
    ["없으면 정상가를", { list_price: 75000, discount_rate: null }, 75000],
    ["10% 면 계산한 값을", { list_price: 75000, discount_rate: 10 }, 67500],
    [
      "원 단위 미만이 나오면 내린 값을",
      { list_price: 29995, discount_rate: 10 },
      26995,
    ],
    [
      "함께 보낸 price 는 버리고 계산한 값을",
      { list_price: 75000, discount_rate: 10, price: 100 },
      67500,
    ],
    [
      "200원이 되는 할인율이면 그 값을",
      { list_price: 20000, discount_rate: 99 },
      200,
    ],
  ])("할인율이 %s 판매가로 저장한다", async (_label, patch, price) => {
    tables.products = productsTable();
    const admin = setup("edit");
    const r = await post(body({ base_monthly_price: 25000, ...patch }));
    expect(r.status).toBe(201);
    expect(insertedRow(admin)).toMatchObject({ price });
  });

  test.each([
    ["할인율 0", { discount_rate: 0 }],
    ["할인율 100", { discount_rate: 100 }],
    ["정수가 아닌 할인율", { discount_rate: 10.5 }],
    ["할인율을 안 보낸 요청", { discount_rate: undefined }],
    ["판매가가 199원이 되는 할인율", { list_price: 19999, discount_rate: 99 }],
  ])("%s 은 400 이고 쓰지 않는다", async (_label, patch) => {
    tables.products = productsTable();
    const admin = setup("edit");
    const r = await post(body(patch));
    expect(r.status).toBe(400);
    expect(insertedRow(admin)).toBeUndefined();
  });

  test("같은 id 로 다른 내용을 보내면 409 PRODUCT_KEY_CONFLICT 다", async () => {
    tables.products = alreadyMade(made);
    setup("edit");
    const r = await post(
      body({ discount_rate: 50, base_monthly_price: 25000 }),
    );
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("PRODUCT_KEY_CONFLICT");
  });

  test("시작 일자와 마감 일자를 함께 보내면 날짜 그대로 저장한다", async () => {
    tables.products = productsTable();
    const admin = setup("edit");
    const r = await post(
      body({
        display_starts_on: "2026-12-01",
        display_ends_on: "2026-12-31",
      }),
    );
    expect(r.status).toBe(201);
    expect(insertedRow(admin)).toMatchObject({
      display_starts_on: "2026-12-01",
      display_ends_on: "2026-12-31",
    });
  });

  test("노출 기간을 비우면 두 일자를 null 로 저장한다", async () => {
    tables.products = productsTable();
    const admin = setup("edit");
    await post(body());
    expect(insertedRow(admin)).toMatchObject({
      display_starts_on: null,
      display_ends_on: null,
    });
  });

  test.each([
    ["시작 일자만", { display_starts_on: "2026-12-01" }],
    ["마감 일자만", { display_ends_on: "2026-12-31" }],
    [
      "마감이 시작보다 이른 기간",
      { display_starts_on: "2026-12-31", display_ends_on: "2026-12-01" },
    ],
  ])("%s 은 400 이고 쓰지 않는다", async (_label, patch) => {
    tables.products = productsTable();
    const admin = setup("edit");
    const r = await post(body(patch));
    expect(r.status).toBe(400);
    expect(insertedRow(admin)).toBeUndefined();
  });
  const monthly = (value: number | null) => ({ unit: "month", value });
  const daily = (value: number | null) => ({ unit: "day", value });

  test.each([
    ["기간제", monthly(3), null, [3, null, null]],
    ["횟수(이용권 30일)", daily(30), 5, [null, 5, 30]],
    ["유효기간 + 횟수", monthly(3), 12, [3, 12, null]],
  ])(
    "%s 상품은 부여 함수가 읽는 개월, 횟수, 유효 일수로 저장한다",
    async (_label, validity, count, [months, quota, days]) => {
      tables.products = productsTable();
      const admin = setup("edit");
      const r = await post(body({ validity, session_quota: count }));
      expect(r.status).toBe(201);
      expect(insertedRow(admin)).toMatchObject({
        duration_months: months,
        session_quota: quota,
        validity_days: days,
      });
    },
  );

  test.each([
    ["유효기간을 안 보내면", { validity: undefined }],
    ["월 값이 비면", { validity: monthly(null) }],
    [
      "월 값이 비고 횟수만 있으면",
      { validity: monthly(null), session_quota: 5 },
    ],
    ["월 값이 0이면", { validity: monthly(0) }],
    ["횟수가 0이면", { session_quota: 0 }],
    ["횟수 없이 일자로 넣으면(부여할 수 없다)", { validity: daily(30) }],
    [
      "횟수 상품의 일수가 30이 아니면",
      { validity: daily(45), session_quota: 5 },
    ],
    ["횟수 상품의 일수가 비면", { validity: daily(null), session_quota: 5 }],
  ])("%s 400 이고 쓰지 않는다", async (_label, patch) => {
    tables.products = productsTable();
    const admin = setup("edit");
    const r = await post(body(patch));
    expect(r.status).toBe(400);
    expect(insertedRow(admin)).toBeUndefined();
  });

  test("같은 id 로 횟수만 다르게 다시 보내면 409 PRODUCT_KEY_CONFLICT 다", async () => {
    tables.products = alreadyMade(made);
    setup("edit");
    const r = await post(body({ session_quota: 2 }));
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("PRODUCT_KEY_CONFLICT");
  });

  // 장기이용 할인 상품(월 입력 + 할인율)만 기준 월 정가를 가진다(PRD-02#11.3).
  test("월 입력 상품에 할인율이 있으면 보낸 기준 월 정가를 저장한다", async () => {
    tables.products = productsTable();
    const admin = setup("edit");
    const r = await post(
      body({
        validity: monthly(3),
        list_price: 75000,
        discount_rate: 10,
        base_monthly_price: 25000,
      }),
    );
    expect(r.status).toBe(201);
    expect(insertedRow(admin)).toMatchObject({ base_monthly_price: 25000 });
  });

  test.each([
    ["안 보낸", undefined],
    ["null 인", null],
    ["0인", 0],
  ])(
    "장기이용 할인 상품에 기준 월 정가가 %s 요청은 400 이고 쓰지 않는다",
    async (_label, base) => {
      tables.products = productsTable();
      const admin = setup("edit");
      const r = await post(
        body({ discount_rate: 10, base_monthly_price: base }),
      );
      expect(r.status).toBe(400);
      expect(insertedRow(admin)).toBeUndefined();
    },
  );

  test.each([
    ["할인이 없는 월 입력 상품", {}],
    [
      "할인한 횟수 이용권",
      { validity: daily(30), session_quota: 5, discount_rate: 10 },
    ],
  ])("%s 은 기준 월 정가를 보내도 비워 저장한다", async (_label, patch) => {
    tables.products = productsTable();
    const admin = setup("edit");
    const r = await post(body({ ...patch, base_monthly_price: 25000 }));
    expect(r.status).toBe(201);
    expect(insertedRow(admin)).toMatchObject({ base_monthly_price: null });
  });

  test.each([
    ["payment_closed", true, false],
    ["hidden", false, false],
  ])(
    "상태 %s 는 is_active %s, is_orderable %s 로 저장한다",
    async (status, isActive, isOrderable) => {
      tables.products = productsTable();
      const admin = setup("edit");
      await post(body({ status }));
      expect(insertedRow(admin)).toMatchObject({
        is_active: isActive,
        is_orderable: isOrderable,
      });
    },
  );
});

describe("GET /api/admin/products/tenants", () => {
  const tenantsHandler = { app, path: "/api/admin/products/tenants" };

  // PRD-02#6: 노출 범위에서 코드와 기관명으로 소속을 찾는다.
  test("view 권한이면 소속의 id, 코드, 기관명을 이름순으로 돌려준다", async () => {
    const tenant = { id: "t1", code: "HNQER873", name: "부산캠퍼스" };
    tables.tenants = ok([tenant]);
    const admin = setup();
    const r = await callRoute(tenantsHandler);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [tenant] });
    expect(argsOf(firstQuery(admin, "tenants"), "order")).toEqual([
      "name",
      { ascending: true },
    ]);
  });

  test("상품 권한이 없으면 403 이다", async () => {
    setup(null);
    const r = await callRoute(tenantsHandler);
    expect(r.status).toBe(403);
  });
});

const PACKAGE_ID = "9b1f3a52-0c1e-4a77-8f0c-2d6f9a1b4c33";
const DIAGNOSE_ID = "11111111-1111-4111-8111-111111111111";
const TARGET_ID = "22222222-2222-4222-8222-222222222222";
const TENANT_ID = "33333333-3333-4333-8333-333333333333";

const packageBody = (patch: Record<string, unknown> = {}) => ({
  id: PACKAGE_ID,
  category_key: "goal",
  name: "부산캠퍼스 특별할인 학습관리 서비스(1개월이용권)",
  summary: "위닝 부산캠퍼스 소속 회원 전용",
  list_price: 9900,
  price: 9900,
  tenant_id: TENANT_ID,
  display_starts_on: null,
  display_ends_on: null,
  status: "selling",
  is_recommended: false,
  components: [
    {
      product_id: DIAGNOSE_ID,
      program_key: "diagnose",
      duration_months: null,
      session_quota: 1,
      list_price: 10000,
    },
    {
      product_id: TARGET_ID,
      program_key: "target",
      duration_months: 1,
      session_quota: null,
      list_price: 25000,
    },
  ],
  ...patch,
});

// 화면이 고른 구성 상품과, 저장 뒤에 다시 읽는 패키지 상품 행.
const packageTables = (saved: Record<string, unknown> = {}) => {
  const savedRow = row({
    id: PACKAGE_ID,
    name: "부산캠퍼스 특별할인 학습관리 서비스(1개월이용권)",
    badge: "위닝 부산캠퍼스 소속 회원 전용",
    list_price: 9900,
    price: 9900,
    tenant_id: TENANT_ID,
    program_key: null,
    duration_months: null,
    ...saved,
  });
  const savedParts = [
    {
      product_id: PACKAGE_ID,
      program_key: "diagnose",
      component_product_id: DIAGNOSE_ID,
      duration_months: null,
      session_quota: 1,
      list_price: 10000,
    },
    {
      product_id: PACKAGE_ID,
      program_key: "target",
      component_product_id: TARGET_ID,
      duration_months: 1,
      session_quota: null,
      list_price: 25000,
    },
  ];
  const eqId = (query: Parameters<Respond>[0], column: string) =>
    query.calls.some((call) => call.method === "eq" && call.args[0] === column);
  tables.products = (query) =>
    eqId(query, "id")
      ? { data: savedRow, error: null }
      : {
          data: [
            row({ id: DIAGNOSE_ID, program_key: "diagnose" }),
            row({ id: TARGET_ID, program_key: "target" }),
          ],
          error: null,
        };
  // 구성 상품이 묶음인지 볼 때는 in, 패키지의 구성을 읽을 때는 eq 로 읽는다.
  tables.bundle_items = (query) => ({
    data: eqId(query, "product_id") ? savedParts : [],
    error: null,
  });
};

function setupPackage(result: unknown = true, level: string | null = "edit") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "products", level }] : [],
    tables,
    rpcs: {
      fn_admin_save_package_product: () => ({ data: result, error: null }),
    },
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

describe("POST /api/admin/products/packages", () => {
  const packagesHandler = { app, path: "/api/admin/products/packages" };
  const post = (body: unknown) =>
    callRoute(packagesHandler, { method: "POST", body });

  beforeEach(() => {
    packageTables();
  });

  // PRD-04#5, PRD-01#9.2
  test("상품과 고른 순서의 구성을 한 번의 저장 함수로 넘긴다", async () => {
    const admin = setupPackage();
    const r = await post(packageBody());
    expect(r.status).toBe(201);
    expect(admin.rpcCalls).toEqual([
      {
        name: "fn_admin_save_package_product",
        args: {
          p_id: PACKAGE_ID,
          p_create: true,
          p_values: {
            service_key: "goal",
            service_name: "목표관리",
            service_desc: "목표를 관리해요",
            service_sort_order: 1,
            name: "부산캠퍼스 특별할인 학습관리 서비스(1개월이용권)",
            badge: "위닝 부산캠퍼스 소속 회원 전용",
            list_price: 9900,
            price: 9900,
            is_active: true,
            is_orderable: true,
            is_recommended: false,
            display_starts_on: null,
            display_ends_on: null,
            tenant_id: TENANT_ID,
          },
          // 기간이 없는 횟수 구성은 유효 30일 이용권이다.
          p_components: [
            {
              component_product_id: DIAGNOSE_ID,
              program_key: "diagnose",
              duration_months: null,
              session_quota: 1,
              validity_days: 30,
              list_price: 10000,
            },
            {
              component_product_id: TARGET_ID,
              program_key: "target",
              duration_months: 1,
              session_quota: null,
              validity_days: null,
              list_price: 25000,
            },
          ],
        },
      },
    ]);
    expect(r.body).toMatchObject({
      id: PACKAGE_ID,
      is_bundle: true,
      tenant_id: TENANT_ID,
    });
  });

  const component = packageBody().components[0];

  test.each([
    ["구성이 없으면", { components: [] }],
    [
      "같은 서비스가 두 번이면",
      { components: [component, { ...component, product_id: TARGET_ID }] },
    ],
    [
      "구성에 이용기간도 횟수도 없으면",
      { components: [{ ...component, session_quota: null }] },
    ],
    [
      "새 구성에 고른 상품이 없으면",
      { components: [{ ...component, product_id: null }] },
    ],
    [
      "고른 상품의 서비스가 다르면",
      { components: [{ ...component, program_key: "growth" }] },
    ],
    [
      "없는 상품을 고르면",
      { components: [{ ...component, product_id: TENANT_ID }] },
    ],
    ["판매가가 정상가보다 크면", { price: 10000 }],
    ["판매가가 최소 금액보다 작으면", { price: 199 }],
    ["노출 기간을 한 일자만 넣으면", { display_starts_on: "2026-12-01" }],
    ["이름이 비면", { name: " " }],
  ])("%s 400 이고 저장하지 않는다", async (_label, patch) => {
    const admin = setupPackage();
    const r = await post(packageBody(patch));
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(admin.rpcCalls).toEqual([]);
  });

  test("고른 상품이 묶음 상품이면 400 이다", async () => {
    tables.bundle_items = ok([{ product_id: DIAGNOSE_ID }]);
    const admin = setupPackage();
    const r = await post(packageBody());
    expect(r.status).toBe(400);
    expect(admin.rpcCalls).toEqual([]);
  });

  test("없는 카테고리는 404 다", async () => {
    tables.products = ok([]);
    const admin = setupPackage();
    const r = await post(packageBody());
    expect(r.status).toBe(404);
    expect(admin.rpcCalls).toEqual([]);
  });

  test("같은 id 로 같은 내용을 다시 보내면 만들어 둔 상품을 돌려준다", async () => {
    setupPackage(false);
    const r = await post(packageBody());
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ id: PACKAGE_ID });
  });

  test.each([
    ["이름", { name: "다른 패키지" }],
    ["판매가", { price: 9000 }],
    ["구성", { components: [packageBody().components[1]] }],
  ])(
    "같은 id 로 %s 값이 다르면 409 PRODUCT_KEY_CONFLICT 다",
    async (_label, patch) => {
      setupPackage(false);
      const r = await post(packageBody(patch));
      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("PRODUCT_KEY_CONFLICT");
    },
  );

  test("view 권한이면 403 이다", async () => {
    const admin = setupPackage(true, "view");
    const r = await post(packageBody());
    expect(r.status).toBe(403);
    expect(admin.rpcCalls).toEqual([]);
  });

  test("저장 함수가 실패하면 500 이다", async () => {
    kit.admin = createAdminFake({
      permissions: [{ resource_key: "products", level: "edit" }],
      tables,
      rpcs: { fn_admin_save_package_product: fail() as never },
    });
    const r = await post(packageBody());
    expect(r.status).toBe(500);
  });
});

describe("PATCH /api/admin/products/packages/:id", () => {
  const patchPackage = (body: unknown) =>
    callRoute(
      { app, path: `/api/admin/products/packages/${PACKAGE_ID}` },
      { method: "PATCH", body },
    );
  const updateBody = (patch: Record<string, unknown> = {}) => {
    const { id: _id, category_key: _key, ...rest } = packageBody(patch);
    return rest;
  };

  beforeEach(() => {
    packageTables();
  });

  // PRD-04#1.5, PRD-01#11.2
  test("p_create 없이 저장 함수에 넘기고 고친 상품을 돌려준다", async () => {
    const admin = setupPackage();
    const r = await patchPackage(updateBody({ list_price: 20000 }));
    expect(r.status).toBe(200);
    expect(admin.rpcCalls[0]?.args).toMatchObject({
      p_id: PACKAGE_ID,
      p_create: false,
      p_values: { list_price: 20000, price: 9900 },
    });
    expect(r.body).toMatchObject({ id: PACKAGE_ID, is_bundle: true });
  });

  test("저장돼 있던 상품 id 없는 구성은 그대로 보낼 수 있다", async () => {
    tables.bundle_items = (query) => ({
      data: query.calls.some(
        (call) => call.args[0] === "product_id" && call.method === "eq",
      )
        ? [
            {
              product_id: PACKAGE_ID,
              program_key: "diagnose",
              component_product_id: null,
              duration_months: null,
              session_quota: 1,
              list_price: 10000,
            },
          ]
        : [],
      error: null,
    });
    const admin = setupPackage();
    const legacy = { ...packageBody().components[0], product_id: null };
    const r = await patchPackage(updateBody({ components: [legacy] }));
    expect(r.status).toBe(200);
    expect(admin.rpcCalls[0]?.args).toMatchObject({
      p_components: [{ component_product_id: null, program_key: "diagnose" }],
    });
  });

  test("저장돼 있지 않던 구성은 상품 id 없이 보낼 수 없다", async () => {
    const admin = setupPackage();
    const added = { ...packageBody().components[0], product_id: null };
    const r = await patchPackage(updateBody({ components: [added] }));
    expect(r.status).toBe(400);
    expect(admin.rpcCalls).toEqual([]);
  });

  test("패키지 상품이 아니면 404 다", async () => {
    setupPackage(false);
    const r = await patchPackage(updateBody());
    expect(r.status).toBe(404);
  });
});

describe("단일 상품의 소속 전용 노출", () => {
  const tenantId = "44444444-4444-4444-8444-444444444444";
  const newId = "5c1d7a30-2b4e-4f19-9c6a-8e0b3d5f7a91";

  // PRD-02#5.3
  test("등록할 때 고른 소속을 상품에 저장한다", async () => {
    tables.products = (query) => {
      const insert = argsOf(query, "insert")?.[0] as object | undefined;
      return insert
        ? {
            data: { ...insert, created_at: "2026-12-11T00:00:00Z" },
            error: null,
          }
        : { data: [{ ...row(), program_key: "target" }], error: null };
    };
    const admin = setup("edit");
    const r = await callRoute(handler, {
      method: "POST",
      body: {
        id: newId,
        category_key: "goal",
        name: "소속 전용 단일 상품",
        list_price: 18000,
        discount_rate: null,
        status: "selling",
        validity: { unit: "month", value: 1 },
        session_quota: null,
        tenant_id: tenantId,
      },
    });

    expect(r.status).toBe(201);
    const inserted = admin.queries
      .map((q) => argsOf(q, "insert")?.[0])
      .find(Boolean);
    expect(inserted).toMatchObject({ tenant_id: tenantId });
    expect(r.body).toMatchObject({ tenant_id: tenantId });
  });

  test.each([
    ["다른 소속으로 바꾸면", tenantId],
    ["전체 노출로 되돌리면", null],
  ])("수정에서 %s 그 값을 저장한다", async (_label, sent) => {
    tables.products = ok(row());
    const admin = setup("edit");
    const r = await callRoute(
      { app, path: "/api/admin/products/:id" },
      {
        method: "PATCH",
        query: { id: PRODUCT_ID },
        body: {
          name: "목표관리 1개월",
          summary: "",
          status: "selling",
          is_recommended: false,
          display_starts_on: null,
          display_ends_on: null,
          base_monthly_price: 10000,
          pricing: null,
          terms: null,
          tenant_id: sent,
        },
      },
    );

    expect(r.status).toBe(200);
    const updated = admin.queries
      .map((q) => argsOf(q, "update")?.[0])
      .find(Boolean);
    expect(updated).toMatchObject({ tenant_id: sent });
  });
});
