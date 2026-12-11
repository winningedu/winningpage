// GET /api/mypage/bundle-items?product_ids=a,b: 번들 상품의 구성 내역(영수증, 결제 상세, 환불 신청 모달이 쓴다).
// 옛 브라우저 조회는 bundle_items select product_id, program_key, duration_months, session_quota, list_price .in product_id 였다.
// list_price 는 결제 전 구성 표시가 읽는다(PRD-04#5). 조회 오류는 빈 목록으로 삼키지 않고 500 이다(화면은 구성 줄만 생략한다).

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
import { bundleItems } from "#api/_routes/mypage/bundle-items.js";

const app = createRootApp().route("/api/mypage/bundle-items", bundleItems);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  query = "?product_ids=p1,p2",
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request(`/api/mypage/bundle-items${query}`, {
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

const ROW = {
  product_id: "p1",
  program_key: "suhaeng",
  duration_months: 1,
  session_quota: 2,
  list_price: 5000,
};

describe("GET /api/mypage/bundle-items", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", "?product_ids=p1", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("상품 번호를 쉼표로 받아 호출자 토큰의 클라이언트로 in 조회한다", async () => {
    kit.rows.bundle_items = { data: [ROW], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [ROW] });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "bundle_items",
        chain: [
          [
            "select",
            [
              "product_id, program_key, duration_months, session_quota, list_price",
            ],
          ],
          ["in", ["product_id", ["p1", "p2"]]],
        ],
      },
    ]);
  });

  test("order_id 가 있으면 지금 구성이 아니라 산 때 저장한 구성을 준다", async () => {
    // PRD-04#5.10 팔린 패키지는 산 때의 구성을 보인다.
    const sold = {
      program_key: "target",
      duration_months: 1,
      session_quota: null,
      list_price: 7000,
    };
    kit.rows.order_items = {
      data: [
        { product_id: "p1", entitlement_snapshot: { components: [sold] } },
      ],
      error: null,
    };
    kit.rows.bundle_items = { data: [ROW], error: null };

    const r = await call("GET", "?product_ids=p1&order_id=o1");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [{ product_id: "p1", ...sold }] });
  });

  test("저장본이 없는 옛 주문 줄은 지금 구성을 읽는다", async () => {
    kit.rows.order_items = {
      data: [{ product_id: "p1", entitlement_snapshot: null }],
      error: null,
    };
    kit.rows.bundle_items = { data: [ROW], error: null };

    const r = await call("GET", "?product_ids=p1&order_id=o1");

    expect(r.body).toEqual({ items: [ROW] });
  });

  test("번들이 아닌 상품이면 빈 목록이다", async () => {
    kit.rows.bundle_items = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
  });

  test("상품 번호가 없으면 400 이고 조회하지 않는다", async () => {
    const r = await call("GET", "");

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("조회 오류는 500 이다", async () => {
    kit.rows.bundle_items = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
