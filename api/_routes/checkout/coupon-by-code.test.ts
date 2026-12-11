// POST /api/checkout/coupon-by-code: 입력한 쿠폰 코드(fn_coupon_by_code)를 호출자 토큰의 클라이언트로 조회한다. 읽기만 해서 Idempotency-Key 를 받지 않는다.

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
import { couponByCode } from "#api/_routes/checkout/coupon-by-code.js";

const app = createRootApp().route("/api/checkout/coupon-by-code", couponByCode);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };
const BODY = {
  orderId: "o1",
  code: "WELCOME",
  subtotal: 10000,
  studentProfileId: "s1",
};

const call = async (
  method: string,
  body: unknown = BODY,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/checkout/coupon-by-code", {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const ROW = {
  id: "c1",
  title: "환영 쿠폰",
  discount_amount: 1000,
  min_amount: 0,
  valid_until: null,
  is_active: true,
  eligible: false,
  reason: "min_amount",
  owner_is_student: null,
  owner_profile_id: null,
};

describe("POST /api/checkout/coupon-by-code", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("POST", BODY, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 코드, 주문 금액, 학생, 주문 id 를 RPC 인자로 넘기고 화면이 쓰는 칸만 돌려준다", async () => {
    kit.rpc.fn_coupon_by_code = { data: [ROW], error: null };

    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        {
          id: "c1",
          title: "환영 쿠폰",
          discount_amount: 1000,
          min_amount: 0,
          valid_until: null,
          is_active: true,
          eligible: false,
          reason: "min_amount",
          owner_is_student: null,
        },
      ],
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_coupon_by_code",
        args: {
          p_code: "WELCOME",
          p_subtotal: 10000,
          p_student_profile_id: "s1",
          p_order_id: "o1",
        },
        chain: [],
      },
    ]);
  });

  test("학생 id 가 없으면 인자 키를 넘기지 않고, 없는 코드는 빈 목록이다", async () => {
    kit.rpc.fn_coupon_by_code = { data: [], error: null };

    const r = await call("POST", { orderId: "o1", code: "X", subtotal: 0 });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
    expect(kit.calls[0]?.args).toEqual({
      p_code: "X",
      p_subtotal: 0,
      p_order_id: "o1",
    });
  });

  test("RPC 오류는 500 이다", async () => {
    kit.rpc.fn_coupon_by_code = { data: null, error: pgError("WC030", "no") };

    expect((await call("POST")).status).toBe(500);
  });

  test("본문이 올바르지 않으면 400 이고 부르지 않는다", async () => {
    const r = await call("POST", { orderId: "o1", subtotal: 1 });

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("GET 은 405 와 Allow 를 준다", async () => {
    const r = await call("GET");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});
