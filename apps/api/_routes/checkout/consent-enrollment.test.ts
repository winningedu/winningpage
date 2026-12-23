// POST /api/checkout/consent-enrollment: 학부모가 학생의 결제 요청에 결제 없이 동의만 한다. fn_consent_enrollment 를 호출자 토큰으로 부른다.
// 쿠폰도 금액도 건드리지 않고 승인 방식(동의만 함), 동의한 학부모, 동의 시각만 주문에 남기므로 멱등 키를 받지 않는다. 같은 호출을 한 번 더 하면 RPC 가 WC023 으로 막는다.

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
import { consentEnrollment } from "#api/_routes/checkout/consent-enrollment.js";

const app = createRootApp().route(
  "/api/checkout/consent-enrollment",
  consentEnrollment,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body: unknown = { orderId: "o1" },
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/checkout/consent-enrollment", {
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
  order_id: "o1",
  status: "pending",
  approval_status: "approved",
  approval_method: "consent_only",
  amount: 9000,
  consented_at: "2026-12-07T01:00:00Z",
};

describe("POST /api/checkout/consent-enrollment", () => {
  test("토큰이 없으면 401 이고 RPC 를 부르지 않는다", async () => {
    const r = await call("POST", { orderId: "o1" }, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 주문 id 만 넘겨 동의하고 결과 행을 돌려준다", async () => {
    kit.rpc.fn_consent_enrollment = { data: [ROW], error: null };

    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [ROW] });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_consent_enrollment",
        args: { p_order_id: "o1" },
        chain: [],
      },
    ]);
  });

  test.each([
    ["WC021", 404, "ORDER_NOT_FOUND"],
    ["WC022", 403, "NOT_ORDER_PARENT"],
    // decisions (2)-6 "동의만 함을 닫는다": fn_consent_enrollment 는 새 동의를 WC162 로 거절한다.
    ["WC162", 409, "CONSENT_CLOSED"],
    ["WC023", 409, "ORDER_NOT_PENDING"],
    ["WC040", 409, "ORDER_NOT_PENDING"],
    ["WC042", 409, "PARENT_LINK_REMOVED"],
    ["WC044", 403, "STUDENT_AGE_NOT_ELIGIBLE"],
  ])("RPC %s 는 %i %s problem 이 된다", async (sqlstate, status, code) => {
    kit.rpc.fn_consent_enrollment = {
      data: null,
      error: pgError(sqlstate, "x"),
    };

    const r = await call("POST");

    expect(r.status).toBe(status);
    expect(r.body.code).toBe(code);
  });

  test("RPC WC162 의 안내 문구는 동의만으로 승인하는 방식을 쉬운 말로 닫는다", async () => {
    kit.rpc.fn_consent_enrollment = {
      data: null,
      error: pgError("WC162", "x"),
    };

    const r = await call("POST");

    expect(r.body.detail).toBe(
      "학부모 동의만으로 승인하는 방식은 이제 쓸 수 없어요. 요청을 반려하거나 직접 결제해 주세요.",
    );
  });

  test("RPC WC044 의 안내 문구는 해요체다", async () => {
    kit.rpc.fn_consent_enrollment = {
      data: null,
      error: pgError("WC044", "x"),
    };

    const r = await call("POST");

    expect(r.body.detail).toBe(
      "만 14세 미만이거나 생년월일이 없는 학생은 본인 명의로 결제할 수 없어요. 요청을 반려하고 직접 결제해 주세요.",
    );
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    const r = await call("GET");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});
