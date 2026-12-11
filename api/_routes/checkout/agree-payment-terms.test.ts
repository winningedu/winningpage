// POST /api/checkout/agree-payment-terms: 결제 약관 3종 동의를 fn_agree_payment_terms 로 기록한다.
// 같은 행을 agreed=true 로 덮어쓰는 upsert 라 돈, 이용횟수, 쿠폰을 바꾸지 않는다. Idempotency-Key 를 받지 않는다.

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
import { agreePaymentTerms } from "#api/_routes/checkout/agree-payment-terms.js";

const app = createRootApp().route(
  "/api/checkout/agree-payment-terms",
  agreePaymentTerms,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/checkout/agree-payment-terms", {
    method,
    headers,
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("POST /api/checkout/agree-payment-terms", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("POST", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 인자 없이 RPC 를 불러 동의를 기록하고 agreed true 를 돌려준다", async () => {
    kit.rpc.fn_agree_payment_terms = { data: { ok: true }, error: null };

    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ agreed: true });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_agree_payment_terms",
        chain: [],
      },
    ]);
    expect(kit.adminCalls).toEqual([]);
  });

  test("RPC 오류는 500 이다", async () => {
    kit.rpc.fn_agree_payment_terms = {
      data: null,
      error: pgError("P0001", "not_authenticated"),
    };

    expect((await call("POST")).status).toBe(500);
  });

  test("GET 은 405 와 Allow 를 준다", async () => {
    const r = await call("GET");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});
