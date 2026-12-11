// GET /api/admin/coupons/:id/codes 계약 검증. 무작위 코드 쿠폰이 만든 코드를 전부 돌려준다.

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

const handler = { app, path: "/api/admin/coupons/:id/codes" };

const COUPON_ID = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";

let tables: Record<string, Respond> = {};

function setup(level: string | null = "view") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "coupons", level }] : [],
    tables,
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const ok =
  (data: unknown): Respond =>
  () => ({ data, error: null });

/** range(from, to) 로 잘라 주는 코드 표. */
const paged =
  (rows: unknown[]): Respond =>
  (query) => {
    const [from, to] = argsOf(query, "range") as [number, number];
    return { data: rows.slice(from, to + 1), error: null };
  };

const codes = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ code: `CODE-${index}` }));

beforeEach(() => {
  tables = {
    coupons: ok({ id: COUPON_ID }),
    coupon_codes: paged(codes(2)),
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const get = () => callRoute(handler, { query: { id: COUPON_ID } });

describe("GET /api/admin/coupons/:id/codes", () => {
  test("CPN-05#4.2 CPN-01#9.3 view 권한이면 그 쿠폰이 만든 코드를 코드 순서로 돌려준다", async () => {
    const admin = setup();
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: codes(2) });
    const query = firstQuery(admin, "coupon_codes");
    expect(argsOf(query, "select")).toEqual(["code"]);
    expect(argsOf(query, "eq")).toEqual(["coupon_id", COUPON_ID]);
    expect(argsOf(query, "order")).toEqual(["code"]);
  });

  test("CPN-05#4.2 코드가 1000개를 넘어도 전부 돌려준다", async () => {
    tables.coupon_codes = paged(codes(2500));
    setup();
    const r = await get();
    expect((r.body as { items: unknown[] }).items).toHaveLength(2500);
  });

  test("없는 쿠폰은 404 NOT_FOUND 이고 코드를 싣지 않는다", async () => {
    tables.coupons = ok(null);
    setup();
    const r = await get();
    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("NOT_FOUND");
    expect(r.body).not.toHaveProperty("items");
  });

  test("권한 행이 없으면 403 FORBIDDEN 이고 코드를 읽지 않는다", async () => {
    const admin = setup(null);
    const r = await get();
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.map((q) => q.table)).not.toContain("coupon_codes");
  });

  test("코드 조회 오류는 500 INTERNAL_ERROR 다", async () => {
    tables.coupon_codes = () => ({ data: null, error: { message: "boom" } });
    setup();
    const r = await get();
    expect(r.status).toBe(500);
    expect(problemCode(r.body)).toBe("INTERNAL_ERROR");
  });
});
