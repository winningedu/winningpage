// GET /api/checkout/self-purchase: 로그인한 학생이 본인 명의로 결제할 수 있는지(만 14세 이상) DB 함수의 답을 그대로 돌려준다.
// decisions parent-student-payment (2)-1: 만 14세는 생일 당일부터, 학생 시간대의 오늘 기준. 나이 계산은 DB 에서만 한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  GOOD_TOKEN,
  kit,
} from "#api/_lib/checkout/checkout.testkit.js";

const admin = vi.hoisted(() => ({
  answer: { data: true, error: null } as {
    data: unknown;
    error: Error | null;
  },
  calls: [] as { name: string; args: unknown }[],
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    ...createAuthAdmin(),
    rpc: async (name: string, args: unknown) => {
      admin.calls.push({ name, args });
      return admin.answer;
    },
  }),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { selfPurchase } from "#api/_routes/checkout/self-purchase.js";

const app = createRootApp().route("/api/checkout/self-purchase", selfPurchase);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/checkout/self-purchase", {
    method,
    headers,
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  admin.calls = [];
  admin.answer = { data: true, error: null };
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/checkout/self-purchase", () => {
  test("토큰이 없으면 401 이고 DB 를 부르지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(admin.calls).toEqual([]);
  });

  test("본인 id 로 나이 확인 함수를 부르고 답을 돌려준다", async () => {
    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ eligible: true });
    expect(r.res.headers.get("cache-control")).toBe("no-store");
    expect(admin.calls).toEqual([
      { name: "fn_student_can_pay_alone", args: { p_student_id: "me" } },
    ]);
  });

  test("만 14세 미만이거나 생년월일이 없으면(false, null) eligible 은 false 다", async () => {
    for (const data of [false, null]) {
      admin.answer = { data, error: null };

      expect((await call("GET")).body).toEqual({ eligible: false });
    }
  });

  test("함수가 실패하면 500 이고 eligible 을 지어내지 않는다", async () => {
    admin.answer = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
    expect(r.body).not.toHaveProperty("eligible");
  });

  test("GET 이 아니면 405", async () => {
    expect((await call("POST")).status).toBe(405);
  });
});
