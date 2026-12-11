// POST /api/mypage/refund-account: 학부모가 계좌 없는 시스템 환불 신청(닫힌 주문의 가상계좌 입금)에 환불계좌를 넣는다(사용자 결정 2026-12-07).
// fn_set_system_refund_account 를 호출자 토큰으로 불러 함수 자신의 판정(없음 WC026, 권한 WC027, 대상 아님 WC134, 세 칸 WC058, 학부모 명의 WC131)이 그대로 적용된다.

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
const BODY = {
  refund_request_id: 7,
  refund_bank: "신한",
  refund_account: "110-123-456789",
  refund_holder: "김학생",
};

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/mypage/refund-account", {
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

describe("POST /api/mypage/refund-account", () => {
  test("호출자 토큰으로 계좌 함수를 부르고 신청 id 와 상태를 돌려준다", async () => {
    kit.rpc.fn_set_system_refund_account = {
      data: { id: 7, status: "approved", refund_account: "110123456789" },
      error: null,
    };

    const r = await call("POST", { ...BODY, account_parent_named: true });

    expect(r.status).toBe(200);
    // 계좌번호는 응답에 다시 싣지 않는다.
    expect(r.body).toEqual({ id: 7, status: "approved" });
    expect(kit.calls).toEqual([
      expect.objectContaining({
        token: GOOD_TOKEN,
        name: "fn_set_system_refund_account",
        args: {
          p_refund_request_id: 7,
          p_refund_bank: "신한",
          p_refund_account: "110-123-456789",
          p_refund_holder: "김학생",
          p_account_parent_named: true,
        },
      }),
    ]);
  });

  test.each([
    ["WC026", 404],
    ["WC027", 403],
    ["WC134", 409],
    ["WC058", 400],
    ["WC131", 409],
  ])("함수의 %s 는 %i 와 같은 code 다", async (code, status) => {
    kit.rpc.fn_set_system_refund_account = {
      data: null,
      error: Object.assign(new Error("raised"), { code }),
    };

    const r = await call("POST", BODY);

    expect([r.status, r.body.code]).toEqual([status, code]);
  });

  test("토큰이 없으면 401 이고 함수를 부르지 않는다", async () => {
    const r = await call("POST", BODY, {});
    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("세 칸이 없으면 400 이고 함수를 부르지 않는다", async () => {
    const r = await call("POST", { refund_request_id: 7 });
    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("GET 은 405 와 Allow", async () => {
    const r = await call("GET");
    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});
