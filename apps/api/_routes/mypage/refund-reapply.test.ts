// POST /api/mypage/refund-reapply: 반려한 자동 취소 실패 신청을 결제한 사람이나 학부모가 다시 신청한다(REV-02#1).
// fn_reapply_system_refund 를 호출자 토큰으로 불러 함수 자신의 판정(없음 WC026, 권한 WC027, 대상 아님 WC168)이 그대로 적용된다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
} from "#api/_lib/mypage/mypage.testkit.js";

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { mypage } from "#api/_routes/mypage/app.js";

const app = createRootApp().route("/api/mypage", mypage);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/mypage/refund-reapply", {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("POST /api/mypage/refund-reapply", () => {
  test("REV-02#1: 호출자 토큰으로 다시 신청 함수를 부르고 새 신청 id 를 돌려준다", async () => {
    kit.rpc.fn_reapply_system_refund = { data: 8, error: null };

    const r = await call("POST", { refund_request_id: 7 });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ id: 8 });
    expect(kit.calls).toEqual([
      expect.objectContaining({
        token: GOOD_TOKEN,
        name: "fn_reapply_system_refund",
        args: { p_refund_request_id: 7 },
      }),
    ]);
  });

  test.each([
    ["WC026", 404],
    ["WC027", 403],
    ["WC168", 409],
  ])("함수의 %s 는 %i 와 같은 code 다", async (code, status) => {
    kit.rpc.fn_reapply_system_refund = {
      data: null,
      error: Object.assign(new Error("raised"), { code }),
    };

    const r = await call("POST", { refund_request_id: 7 });

    expect([r.status, r.body.code]).toEqual([status, code]);
  });

  test("토큰이 없으면 401 이고 함수를 부르지 않는다", async () => {
    const r = await call("POST", { refund_request_id: 7 }, {});
    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("신청 id 가 없으면 400 이고 함수를 부르지 않는다", async () => {
    const r = await call("POST", {});
    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("GET 은 405 와 Allow", async () => {
    const r = await call("GET");
    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});
