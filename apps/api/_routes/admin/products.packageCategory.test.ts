// PRD-01#2.7: 패키지의 카테고리도 상품 목록의 카테고리 목록에 함께 보인다. 패키지만 쓰는 카테고리도 빠지지 않는다.

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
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

const ok =
  (data: unknown): Respond =>
  () => ({ data, error: null });

const product = (patch: Record<string, unknown>) => ({
  id: "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11",
  service_key: "goal",
  service_name: "목표관리",
  service_desc: null,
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

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("PRD-01#2.7 패키지만 쓰는 카테고리도 단일 상품이나 만들어 둔 카테고리 없이 카테고리 목록에 들어간다", async () => {
  const packageId = "9a1b2c3d-5b1e-4c55-9a52-0f6d1f8f9b22";
  kit.admin = createAdminFake({
    permissions: [{ resource_key: "products", level: "view" }],
    tables: {
      products: ok([
        product({}),
        product({
          id: packageId,
          service_key: "busan",
          service_name: "부산캠퍼스 특별할인",
          name: "부산캠퍼스 패키지",
        }),
      ]),
      bundle_items: ok([{ product_id: packageId }]),
      product_categories: ok([]),
    },
  });

  const r = await callRoute(handler);

  expect(r.status).toBe(200);
  const body = r.body as {
    categories: { key: string; name: string }[];
    items: { service_key: string; is_bundle: boolean }[];
  };
  expect(body.categories.map((category) => category.name)).toEqual([
    "목표관리",
    "부산캠퍼스 특별할인",
  ]);
  expect(
    body.items.find((item) => item.service_key === "busan")?.is_bundle,
  ).toBe(true);
});
