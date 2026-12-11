// GET /api/admin/coupons/scope-options 계약 검증. 적용 범위(CPN-02#7)와 적용 제외 상품(CPN-02#8)에서 고를 대상이다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  problemCode,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const handler = { app, path: "/api/admin/coupons/scope-options" };

const product = (id: string, name: string, key: string) => ({
  id,
  name,
  service_key: key,
  service_name: `${key} 서비스`,
});

function setup(level: string | null = "view") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "coupons", level }] : [],
    tables: {
      products: () => ({
        data: [
          product("p1", "1회권", "growth"),
          product("p2", "5회권", "growth"),
          product("p3", "부산 패키지", "campus"),
        ],
        error: null,
      }),
      product_categories: () => ({
        data: [
          { key: "growth", name: "다른 이름" },
          { key: "inquiry", name: "심화탐구" },
        ],
        error: null,
      }),
    },
  });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/admin/coupons/scope-options", () => {
  test("카테고리는 상품 관리의 상품 카테고리이고 상품 관리에 있는 상품을 모두 준다", async () => {
    setup();
    const r = await callRoute(handler, {});
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      categories: [
        { key: "growth", name: "growth 서비스" },
        { key: "campus", name: "campus 서비스" },
        { key: "inquiry", name: "심화탐구" },
      ],
      products: [
        { id: "p1", name: "1회권", categoryName: "growth 서비스" },
        { id: "p2", name: "5회권", categoryName: "growth 서비스" },
        { id: "p3", name: "부산 패키지", categoryName: "campus 서비스" },
      ],
    });
  });

  test("권한 행이 없으면 403 FORBIDDEN 이다", async () => {
    setup(null);
    const r = await callRoute(handler, {});
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
  });

  test("GET 이외는 405 다", async () => {
    setup("edit");
    const r = await callRoute(handler, { method: "POST" });
    expect(r.status).toBe(405);
  });
});
