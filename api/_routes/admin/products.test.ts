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
          is_bundle: false,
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

  test("묶음 상품은 is_bundle 이 true 다", async () => {
    tables.bundle_items = ok([{ product_id: PRODUCT_ID }]);
    setup();
    const r = await callRoute(handler);
    expect(
      (r.body as { items: { is_bundle: boolean }[] }).items[0]?.is_bundle,
    ).toBe(true);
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
  const patch = (body: unknown = { is_recommended: true }, id = PRODUCT_ID) =>
    callRoute(url, { method: "PATCH", body, query: { id } });

  test("view 권한으로는 403 FORBIDDEN 이고 쓰지 않는다", async () => {
    const admin = setup("view");
    const r = await patch();
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.map((q) => q.table)).not.toContain("products");
  });

  test("추천 배지를 바꾸고 묶음 여부를 붙인 상품을 돌려준다", async () => {
    tables.products = ok(row({ is_recommended: true }));
    tables.bundle_items = ok([{ product_id: PRODUCT_ID }]);
    const admin = setup("edit");
    const r = await patch();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      id: PRODUCT_ID,
      is_recommended: true,
      is_bundle: true,
    });
    expect(r.body).not.toHaveProperty("service_desc");
    const query = firstQuery(admin, "products");
    expect(argsOf(query, "update")).toEqual([{ is_recommended: true }]);
    expect(argsOf(query, "eq")).toEqual(["id", PRODUCT_ID]);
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
    ["불리언이 아닌 값", { is_recommended: "yes" }],
    ["빈 본문", {}],
  ])("%s 이면 400 VALIDATION_FAILED 이고 쓰지 않는다", async (_l, body) => {
    const admin = setup("edit");
    const r = await patch(body);
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(admin.queries.map((q) => q.table)).not.toContain("products");
  });

  test("uuid 가 아닌 id 는 400 VALIDATION_FAILED 이다", async () => {
    setup("edit");
    const r = await patch({ is_recommended: true }, "x");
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
