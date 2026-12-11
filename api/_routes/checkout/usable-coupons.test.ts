// GET /api/checkout/usable-coupons: 주문 금액에 쓸 수 있는 쿠폰(fn_usable_coupons)과 중복 사용 여부를 호출자 토큰의 클라이언트로 읽는다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  pgError,
} from "#api/_lib/checkout/checkout.testkit.js";

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { usableCoupons } from "#api/_routes/checkout/usable-coupons.js";

const app = createRootApp().route(
  "/api/checkout/usable-coupons",
  usableCoupons,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  query = "?orderId=o1&subtotal=10000&studentProfileId=s1",
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request(`/api/checkout/usable-coupons${query}`, {
    method,
    headers,
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const ROW = {
  id: "c1",
  title: "신규 쿠폰",
  discount_amount: 1000,
  min_amount: 0,
  valid_until: null,
  is_active: true,
  eligible: true,
  reason: null,
  owner_is_student: true,
  owner_profile_id: "s1",
};
const COUPON_ROW = {
  id: "c1",
  title: "신규 쿠폰",
  discount_amount: 1000,
  min_amount: 0,
  valid_until: null,
  is_active: true,
  eligible: true,
  reason: null,
  owner_is_student: true,
};

describe("GET /api/checkout/usable-coupons", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", undefined, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 주문 금액과 학생, 주문 id 를 RPC 인자로 넘기고 쿠폰 목록과 중복 사용 여부를 돌려준다", async () => {
    kit.rpc.fn_usable_coupons = { data: [ROW], error: null };
    kit.rows.coupons = { data: [{ id: "c1", stackable: true }], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [COUPON_ROW], stackable: { c1: true } });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_usable_coupons",
        args: {
          p_subtotal: 10000,
          p_student_profile_id: "s1",
          p_order_id: "o1",
        },
        chain: [],
      },
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "coupons",
        chain: [
          ["select", ["id, stackable"]],
          ["eq", ["is_active", true]],
        ],
      },
    ]);
  });

  test("학생 id 가 없으면 인자 키를 아예 넘기지 않는다", async () => {
    kit.rpc.fn_usable_coupons = { data: [], error: null };
    kit.rows.coupons = { data: [], error: null };

    const r = await call("GET", "?orderId=o1&subtotal=10000");

    expect(r.status).toBe(200);
    expect(kit.calls[0]?.args).toEqual({ p_subtotal: 10000, p_order_id: "o1" });
  });

  test("쿠폰 RPC 오류는 500 이고 중복 사용 여부는 읽지 않는다", async () => {
    kit.rpc.fn_usable_coupons = { data: null, error: pgError("WC030", "no") };

    const r = await call("GET");

    expect(r.status).toBe(500);
    expect(kit.calls.map((c) => c.name)).toEqual(["fn_usable_coupons"]);
  });

  test("중복 사용 여부를 못 읽어도 쿠폰 목록은 주고 중복 사용 여부는 비운다", async () => {
    kit.rpc.fn_usable_coupons = { data: [ROW], error: null };
    kit.rows.coupons = { data: null, error: pgError("XX000", "boom") };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [COUPON_ROW], stackable: {} });
  });

  test("주문이 아직 없으면 orderId 없이도 읽고 주문 id 인자는 null 로 넘겨 인자 3개짜리 함수를 고른다", async () => {
    kit.rpc.fn_usable_coupons = { data: [ROW], error: null };
    kit.rows.coupons = { data: [], error: null };

    const r = await call("GET", "?subtotal=10000&studentProfileId=s1");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [COUPON_ROW], stackable: {} });
    expect(kit.calls[0]?.args).toEqual({
      p_subtotal: 10000,
      p_student_profile_id: "s1",
      p_order_id: null,
    });
  });

  test("subtotal 이 없으면 400 이다", async () => {
    expect((await call("GET", "?orderId=o1")).status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
