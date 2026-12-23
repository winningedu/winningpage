// GET /api/checkout/payment-agreement: 결제 약관 3종에 모두 동의한 적이 있는지 호출자 토큰의 클라이언트로 읽는다(user_term_agreements own read RLS).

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
import { paymentAgreement } from "#api/_routes/checkout/payment-agreement.js";

const app = createRootApp().route(
  "/api/checkout/payment-agreement",
  paymentAgreement,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/checkout/payment-agreement", {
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

const TERMS = (agreed: (boolean | null)[]) => ({
  data: ["refund_notice", "payment_terms", "payment_consent"]
    .slice(0, agreed.length)
    .map((code, i) => ({
      code,
      user_term_agreements: agreed[i] === null ? [] : [{ agreed: agreed[i] }],
    })),
  error: null,
});

describe("GET /api/checkout/payment-agreement", () => {
  test("토큰이 없으면 401 이고 아무것도 읽지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("활성 약관 3종을 모두 동의했으면 agreed true 이고 호출자 토큰으로 terms 를 읽는다", async () => {
    kit.rows.terms = TERMS([true, true, true]);

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ agreed: true });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "terms",
        chain: [
          ["select", ["code, user_term_agreements(agreed)"]],
          [
            "in",
            ["code", ["refund_notice", "payment_terms", "payment_consent"]],
          ],
          ["eq", ["is_active", true]],
        ],
      },
    ]);
  });

  test("하나라도 동의하지 않았거나 약관이 3종이 아니면 agreed false 다", async () => {
    kit.rows.terms = TERMS([true, true, null]);
    expect((await call("GET")).body).toEqual({ agreed: false });

    kit.rows.terms = TERMS([true, true]);
    expect((await call("GET")).body).toEqual({ agreed: false });

    kit.rows.terms = {
      data: [
        { code: "refund_notice", user_term_agreements: [{ agreed: false }] },
        { code: "payment_terms", user_term_agreements: [{ agreed: true }] },
        { code: "payment_consent", user_term_agreements: [{ agreed: true }] },
      ],
      error: null,
    };
    expect((await call("GET")).body).toEqual({ agreed: false });
  });

  test("읽기 오류는 500 이다", async () => {
    kit.rows.terms = { data: null, error: pgError("XX000", "boom") };

    expect((await call("GET")).status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
