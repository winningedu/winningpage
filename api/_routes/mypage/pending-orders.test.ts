// GET /api/mypage/pending-orders: 학부모가 받은 결제 요청 목록(ParentPaymentsTab 의 결제 신청하기 섹션).
// 조회는 옛 브라우저 조회와 같은 사슬이다. 각 요청에는 자녀가 본인 명의로 결제할 수 있는지(student_can_pay_alone, 만 14세 이상)를 DB 함수로 확인해 붙인다. 옛 조회와 다른 점: 조회 오류는 빈 목록으로 삼키지 않고 500 이다(화면은 이전 목록을 그대로 둔다).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  ME,
  SERVICE_ROLE,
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
import { pendingOrders } from "#api/_routes/mypage/pending-orders.js";

const app = createRootApp().route("/api/mypage/pending-orders", pendingOrders);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/mypage/pending-orders", {
    method,
    headers,
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  kit.adminRpc.fn_is_linked_pair = { data: true, error: null };
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const PENDING_COLUMNS =
  "id, order_name, amount, status, approval_status, approval_method, student_profile_id, created_at, order_items(name, list_price, price, quantity, product_id), list_amount, discount_amount, coupon_redemptions(discount_amount, voided_at, coupons(title))";

const ROW = {
  id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 1000,
  status: "pending",
  approval_status: "requested",
  student_profile_id: "s1",
  created_at: "2026-11-02T00:00:00Z",
  order_items: [
    {
      name: "위닝 목표관리",
      list_price: 1000,
      price: 1000,
      quantity: 1,
      product_id: "p1",
    },
  ],
  list_amount: 1000,
  discount_amount: 0,
  coupon_redemptions: [],
};

describe("GET /api/mypage/pending-orders", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("옛 브라우저 조회와 같은 사슬로 호출자 토큰의 클라이언트가 읽는다", async () => {
    kit.rows.orders = { data: [ROW], error: null };
    kit.adminRpc.fn_student_can_pay_alone = { data: true, error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [{ ...ROW, student_can_pay_alone: true }],
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "orders",
        chain: [
          ["select", [PENDING_COLUMNS]],
          [
            "or",
            [
              `parent_profile_id.eq.${ME},and(approval_method.eq.self,student_profile_id.eq.${ME})`,
            ],
          ],
          ["eq", ["status", "pending"]],
          ["in", ["approval_status", ["requested", "approved"]]],
          ["order", ["created_at", { ascending: false }]],
        ],
      },
      {
        token: SERVICE_ROLE,
        kind: "rpc",
        name: "fn_is_linked_pair",
        args: { p_a: "s1", p_b: ME },
        chain: [],
      },
      {
        token: SERVICE_ROLE,
        kind: "rpc",
        name: "fn_student_can_pay_alone",
        args: { p_student_id: "s1" },
        chain: [],
      },
    ]);
  });

  test("학부모 본인 몫(self) 주문도 같이 읽고 연결과 나이는 묻지 않는다", async () => {
    kit.rows.orders = {
      data: [
        {
          ...ROW,
          id: "mine",
          approval_method: "self",
          approval_status: "approved",
          student_profile_id: ME,
        },
      ],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body.items).toEqual([
      expect.objectContaining({ id: "mine", student_can_pay_alone: false }),
    ]);
    expect(kit.calls.map((c) => c.name)).toEqual(["orders"]);
  });

  test("자녀마다 한 번만 확인하고 자녀별 결과를 각 요청에 붙인다", async () => {
    kit.rows.orders = {
      data: [
        { ...ROW, id: "o1" },
        { ...ROW, id: "o2", student_profile_id: "s2" },
        { ...ROW, id: "o3" },
      ],
      error: null,
    };
    kit.adminRpc.fn_student_can_pay_alone = (args) => ({
      data: (args as { p_student_id: string }).p_student_id === "s1",
      error: null,
    });

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(
      r.body.items.map(
        (item: { id: string; student_can_pay_alone: boolean }) => [
          item.id,
          item.student_can_pay_alone,
        ],
      ),
    ).toEqual([
      ["o1", true],
      ["o2", false],
      ["o3", true],
    ]);
    expect(
      kit.calls
        .filter((call) => call.name === "fn_student_can_pay_alone")
        .map((call) => call.args),
    ).toEqual([{ p_student_id: "s1" }, { p_student_id: "s2" }]);
  });

  test("연결이 끊긴 자녀는 나이 확인을 부르지 않고 false 로 붙는다(옛 요청으로 나이대를 알 수 없다)", async () => {
    kit.rows.orders = { data: [ROW], error: null };
    kit.adminRpc.fn_is_linked_pair = { data: false, error: null };
    kit.adminRpc.fn_student_can_pay_alone = { data: true, error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body.items[0].student_can_pay_alone).toBe(false);
    expect(kit.calls.filter((call) => call.kind === "rpc")).toEqual([
      {
        token: SERVICE_ROLE,
        kind: "rpc",
        name: "fn_is_linked_pair",
        args: { p_a: "s1", p_b: ME },
        chain: [],
      },
    ]);
  });

  test("연결 확인 RPC 오류는 500 이다", async () => {
    kit.rows.orders = { data: [ROW], error: null };
    kit.adminRpc.fn_is_linked_pair = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("확인이 true 가 아니면 false 로 붙는다", async () => {
    kit.rows.orders = { data: [ROW], error: null };
    kit.adminRpc.fn_student_can_pay_alone = { data: null, error: null };

    const r = await call("GET");

    expect(r.body.items[0].student_can_pay_alone).toBe(false);
  });

  test("확인 RPC 오류는 500 이다", async () => {
    kit.rows.orders = { data: [ROW], error: null };
    kit.adminRpc.fn_student_can_pay_alone = {
      data: null,
      error: new Error("boom"),
    };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("결제 요청이 없으면 빈 목록이다", async () => {
    kit.rows.orders = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
    expect(kit.calls.some((call) => call.kind === "rpc")).toBe(false);
  });

  test("조회 오류는 500 이다", async () => {
    kit.rows.orders = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
