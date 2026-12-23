// POST /api/mypage/refund-response: 학부모가 자녀의 환불 신청에 응답한다(fn_respond_refund)를 호출자 토큰으로 부른다.
// 옛 브라우저 호출은 rpc fn_respond_refund { p_refund_request_id, p_approve, [p_reject_reason], [p_refund_bank, p_refund_account, p_refund_holder] } 였다.
//
// 옛 호출과 다른 점
//   - 요청 형식이 틀리면 400 VALIDATION_FAILED(인증이 먼저다).
//   - 거부 사유는 problem 바디의 code(WC026 등)로 온다. 알 수 없는 오류는 500 이다.
//   - Idempotency-Key 를 받지 않는다: 이 함수는 돈, 회차, 쿠폰을 바꾸지 않고(환불 실행은 어드민의 fn_complete_refund) 신청 행을 잠근 채
//     응답 상태를 한 번만 바꾼다. 이미 응답한 신청은 WC028 로 막혀 재전송이 두 번 적용되지 않는다(DB 가드가 멱등 장치다).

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
import { refundResponse } from "#api/_routes/mypage/refund-response.js";

const app = createRootApp().route(
  "/api/mypage/refund-response",
  refundResponse,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/mypage/refund-response", {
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

const ROW = {
  id: 7,
  status: "requested",
  approval_status: "approved",
  amount: 900,
};

const sqlError = (code: string) => Object.assign(new Error(code), { code });

describe("POST /api/mypage/refund-response", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("POST", { refund_request_id: 7, approve: true }, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("승인은 옛 호출과 같은 인자(신청 번호, 승인 여부)만 보낸다", async () => {
    kit.rpc.fn_respond_refund = { data: ROW, error: null };

    const r = await call("POST", { refund_request_id: 7, approve: true });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      id: 7,
      status: "requested",
      approval_status: "approved",
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_respond_refund",
        args: { p_refund_request_id: 7, p_approve: true },
        chain: [],
      },
    ]);
  });

  test("가상계좌 승인은 환불계좌 세 칸을 함께 넘긴다", async () => {
    kit.rpc.fn_respond_refund = { data: ROW, error: null };

    await call("POST", {
      refund_request_id: 7,
      approve: true,
      refund_bank: "국민",
      refund_account: "123456",
      refund_holder: "홍길동",
    });

    expect(kit.calls[0]?.args).toEqual({
      p_refund_request_id: 7,
      p_approve: true,
      p_refund_bank: "국민",
      p_refund_account: "123456",
      p_refund_holder: "홍길동",
    });
  });

  test("학부모 명의 계좌 표시는 p_account_parent_named 로 넘긴다", async () => {
    kit.rpc.fn_respond_refund = { data: ROW, error: null };

    await call("POST", {
      refund_request_id: 7,
      approve: true,
      refund_bank: "국민",
      refund_account: "123456",
      refund_holder: "김학부모",
      account_parent_named: true,
    });

    expect(kit.calls[0]?.args).toMatchObject({
      p_refund_request_id: 7,
      p_account_parent_named: true,
    });
  });

  test("반려는 사유를 p_reject_reason 으로 넘긴다", async () => {
    kit.rpc.fn_respond_refund = {
      data: { ...ROW, approval_status: "rejected" },
      error: null,
    };

    const r = await call("POST", {
      refund_request_id: 7,
      approve: false,
      reject_reason: "잘못 신청함",
    });

    expect(r.status).toBe(200);
    expect(kit.calls[0]?.args).toEqual({
      p_refund_request_id: 7,
      p_approve: false,
      p_reject_reason: "잘못 신청함",
    });
  });

  test("신청 번호가 숫자가 아니면 400 이고 부르지 않는다", async () => {
    const r = await call("POST", { refund_request_id: "x", approve: true });

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test.each([
    ["WC026", 404],
    ["WC027", 403],
    ["WC028", 409],
    ["WC029", 400],
    ["WC058", 400],
    ["WC131", 409],
    ["WC155", 409],
  ])(
    "함수가 %s 로 거부하면 %i 이고 같은 code 를 싣는다",
    async (code, status) => {
      kit.rpc.fn_respond_refund = { data: null, error: sqlError(code) };

      const r = await call("POST", { refund_request_id: 7, approve: false });

      expect(r.status).toBe(status);
      expect(r.body.code).toBe(code);
    },
  );

  test("알 수 없는 오류는 500 이다", async () => {
    kit.rpc.fn_respond_refund = { data: null, error: sqlError("XX000") };

    const r = await call("POST", { refund_request_id: 7, approve: true });

    expect(r.status).toBe(500);
  });

  test("GET 은 405 와 Allow 를 준다", async () => {
    const r = await call("GET");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});
