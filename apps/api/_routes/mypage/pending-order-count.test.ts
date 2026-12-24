// GET /api/mypage/pending-order-count: 학부모의 결제 대기 주문 건수(마이페이지 탭 배지).
// 옛 브라우저 조회와 같은 사슬이다: orders select id (count exact, head) .eq parent_profile_id .eq status pending .in approval_status [requested, approved].
// 옛 조회와 다른 점: 오류는 건수 0 으로 삼키지 않고 500 이다(화면 훅이 0 으로 읽는다).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  ME,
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
import { pendingOrderCount } from "#api/_routes/mypage/pending-order-count.js";

const app = createRootApp().route(
  "/api/mypage/pending-order-count",
  pendingOrderCount,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/mypage/pending-order-count", {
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

describe("GET /api/mypage/pending-order-count", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("옛 브라우저 조회와 같은 사슬로 호출자 토큰의 클라이언트가 센다", async () => {
    kit.rows.orders = { data: null, count: 3, error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ count: 3 });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "orders",
        chain: [
          ["select", ["id", { count: "exact", head: true }]],
          ["eq", ["parent_profile_id", ME]],
          ["eq", ["status", "pending"]],
          ["in", ["approval_status", ["requested", "approved"]]],
          ["eq", ["approval_method", "parent_pays"]],
        ],
      },
    ]);
  });

  test("개수가 비어 오면 0 이다", async () => {
    kit.rows.orders = { data: null, count: null, error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ count: 0 });
  });

  test("조회 오류는 500 이다", async () => {
    kit.rows.orders = { data: null, count: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
