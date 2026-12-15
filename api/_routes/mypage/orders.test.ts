// GET /api/mypage/orders: 마이페이지 결제 내역(주문과 환불 신청). 두 조회는 옛 브라우저 조회(useMyPageOrders)와 같은 사슬이다.
// 옛 조회와 다른 점: 조회 오류는 빈 목록으로 삼키지 않고 500 이다.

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
import { orders } from "#api/_routes/mypage/orders.js";

const app = createRootApp().route("/api/mypage/orders", orders);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/mypage/orders", { method, headers });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const ORDER_COLUMNS =
  "id, order_name, amount, paid_at, status, approval_status, approval_method, reject_reason, method, created_at, vat:raw->>vat, card:raw->card, virtual_account:raw->virtualAccount, easy_pay:raw->easyPay, cash_receipt:raw->cashReceipt, approved_at:raw->>approvedAt, order_items(name, list_price, price, quantity, product_id), list_amount, discount_amount, coupon_redemptions(discount_amount, voided_at, coupons(title)), user_id, payer_notice_state";

const REFUND_COLUMNS =
  "id, order_id, order_name, amount, gross_amount, reason, status, approval_status, student_profile_id, created_at, quote, order_item_ids, terms_version, account_parent_named, created_by_system, refund_bank, refund_account_rejected_at, user_id, parent_profile_id";

const ORDER = {
  id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 1000,
  created_at: "2026-11-01T00:00:00Z",
  paid_at: "2026-11-02T00:00:00Z",
  status: "paid",
  approval_status: "approved",
  reject_reason: null,
  method: "카드",
  vat: "91",
  card: { cardType: "신용", number: "1234" },
  virtual_account: null,
  easy_pay: null,
  cash_receipt: null,
  approved_at: "2026-11-02T00:00:00Z",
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
  payer_notice_state: null,
};

const REFUND = {
  id: 7,
  order_id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 900,
  gross_amount: 1000,
  reason: "단순 변심",
  status: "requested",
  approval_status: "requested",
  student_profile_id: "s1",
  created_at: "2026-11-03T00:00:00Z",
  quote: [],
  order_item_ids: null,
  terms_version: "v10",
  account_parent_named: false,
  created_by_system: false,
};

const STATUS_ROW = {
  order_id: ORDER.id,
  status_word: "결제 완료",
  refunded_amount: 0,
  max_refund_amount: 1000,
};

const STATUS_FIELDS = {
  status_word: "결제 완료",
  refunded_amount: 0,
  max_refund_amount: 1000,
};

describe("GET /api/mypage/orders", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("옛 브라우저 조회와 같은 사슬로 두 목록을 읽어 돌려준다", async () => {
    kit.rows.orders = { data: [ORDER], error: null };
    kit.rpc.fn_my_order_status = { data: [STATUS_ROW], error: null };
    kit.rows.refund_requests = {
      data: [
        { ...REFUND, refund_bank: null, refund_account_rejected_at: null },
      ],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    // 은행 이름은 계좌 입력 여부 판정에만 쓰고 응답에 싣지 않는다.
    expect(r.body).toEqual({
      orders: [{ ...ORDER, ...STATUS_FIELDS }],
      refunds: [
        {
          ...REFUND,
          needs_refund_account: false,
          account_rejected: false,
          can_reapply: false,
        },
      ],
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "orders",
        chain: [
          ["select", [ORDER_COLUMNS]],
          ["or", [`parent_profile_id.eq.${ME},student_profile_id.eq.${ME}`]],
          [
            "in",
            [
              "status",
              ["pending", "paid", "waiting_deposit", "canceled", "refunded"],
            ],
          ],
          ["order", ["created_at", { ascending: false }]],
        ],
      },
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "refund_requests",
        chain: [
          ["select", [REFUND_COLUMNS]],
          ["or", [`student_profile_id.eq.${ME},parent_profile_id.eq.${ME}`]],
          ["order", ["created_at", { ascending: false }]],
        ],
      },
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_my_order_status",
        args: { p_order_ids: [ORDER.id] },
        chain: [],
      },
    ]);
  });

  test("상태 말과 환불 금액은 서버 함수가 준 값을 주문마다 싣는다", async () => {
    kit.rows.orders = {
      data: [ORDER, { ...ORDER, id: "order_2" }],
      error: null,
    };
    kit.rpc.fn_my_order_status = {
      data: [
        STATUS_ROW,
        {
          order_id: "order_2",
          status_word: "일부 환불",
          refunded_amount: 400,
          max_refund_amount: 600,
        },
      ],
      error: null,
    };
    kit.rows.refund_requests = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body.orders[1]).toMatchObject({
      id: "order_2",
      status_word: "일부 환불",
      refunded_amount: 400,
      max_refund_amount: 600,
    });
  });

  test("상태 함수가 어떤 주문의 줄을 주지 않으면(두 읽기 사이에 상태가 바뀜) 그 주문만 빼고 기록하며 500 이 아니다", async () => {
    kit.rows.orders = {
      data: [ORDER, { ...ORDER, id: "order_2" }],
      error: null,
    };
    kit.rpc.fn_my_order_status = { data: [STATUS_ROW], error: null };
    kit.rows.refund_requests = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body.orders.map((order: { id: string }) => order.id)).toEqual([
      ORDER.id,
    ]);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("mypage/orders"),
      "order_2",
    );
  });

  // 안내를 못 받은 상태는 결제한 사람에게만 보인다(REV-02#1.16). 다른 보는 사람에게는 null 이다.
  test.each([
    ["결제한 사람에게 보낸 결과 failed", ME, "failed", "failed"],
    ["결제한 사람에게 보낸 결과 no_phone", ME, "no_phone", "no_phone"],
    ["결제한 사람이 아니면 가린다", "payer", "failed", null],
  ])("%s", async (_name, payer, state, shown) => {
    kit.rows.orders = {
      data: [{ ...ORDER, user_id: payer, payer_notice_state: state }],
      error: null,
    };
    kit.rpc.fn_my_order_status = { data: [STATUS_ROW], error: null };
    kit.rows.refund_requests = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body.orders[0].payer_notice_state).toBe(shown);
  });

  test("상태 함수 오류는 500 이다", async () => {
    kit.rows.orders = { data: [ORDER], error: null };
    kit.rpc.fn_my_order_status = { data: null, error: new Error("boom") };
    kit.rows.refund_requests = { data: [], error: null };

    expect((await call("GET")).status).toBe(500);
  });

  // 닫힌 주문에 가상계좌 입금이 와서 시스템이 만든 환불 신청은 학부모가 환불계좌를 넣어야 관리자가 처리할 수 있다(사용자 결정 2026-12-07).
  test.each([
    [
      { created_by_system: true, status: "approved", refund_bank: null },
      true,
      true,
    ],
    [
      { created_by_system: true, status: "approved", refund_bank: "신한" },
      true,
      false,
    ],
    [
      { created_by_system: true, status: "approved", refund_bank: null },
      false,
      false,
    ],
    [
      { created_by_system: false, status: "approved", refund_bank: null },
      true,
      false,
    ],
    [
      { created_by_system: true, status: "completed", refund_bank: null },
      true,
      false,
    ],
  ])(
    "환불 %o, 가상계좌 주문 %s 이면 needs_refund_account 는 %s",
    async (refund, va, expected) => {
      kit.rows.orders = {
        data: [
          {
            ...ORDER,
            status: "canceled",
            virtual_account: va ? { accountNumber: "X" } : null,
          },
        ],
        error: null,
      };
      kit.rpc.fn_my_order_status = { data: [STATUS_ROW], error: null };
      kit.rows.refund_requests = {
        data: [{ ...REFUND, order_id: ORDER.id, ...refund }],
        error: null,
      };

      const r = await call("GET");

      expect(r.status).toBe(200);
      expect(r.body.refunds[0].needs_refund_account).toBe(expected);
      expect(r.body.refunds[0]).not.toHaveProperty("refund_bank");
    },
  );

  // 토스가 계좌를 거절하면 결제한 사람의 마이페이지에서만 계좌를 다시 받는다(REV-02-1#2.8). ME 가 보는 사람, s1 이 학생이다.
  const REJECTED = {
    refund_account_rejected_at: "2026-11-04T00:00:00Z",
    refund_bank: "신한",
    status: "approved",
  };
  const OPEN_SYSTEM = {
    created_by_system: true,
    status: "approved",
    refund_bank: null,
  };
  test.each([
    ["결제한 학부모", ME, "s1", REJECTED, true, true],
    ["결제한 학생", ME, ME, REJECTED, true, true],
    [
      "결제한 학부모(처리중)",
      ME,
      "s1",
      { ...REJECTED, status: "processing" },
      true,
      true,
    ],
    ["학생 결제 주문의 학부모", "s1", "s1", REJECTED, false, false],
    ["학부모 결제 주문의 학생", "p1", ME, REJECTED, false, false],
    [
      "완료된 신청의 결제자",
      ME,
      "s1",
      { ...REJECTED, status: "completed" },
      false,
      false,
    ],
    ["학부모 결제 시스템 신청의 학생", "p1", ME, OPEN_SYSTEM, false, false],
    ["학생 결제 시스템 신청의 학생", ME, ME, OPEN_SYSTEM, true, false],
  ])(
    "%s 화면은 계좌 입력과 거절 여부를 따로 받는다",
    async (_, payer, student, refund, needs, rejected) => {
      kit.rows.orders = {
        data: [
          { ...ORDER, user_id: payer, virtual_account: { accountNumber: "X" } },
        ],
        error: null,
      };
      kit.rpc.fn_my_order_status = { data: [STATUS_ROW], error: null };
      kit.rows.refund_requests = {
        data: [
          {
            ...REFUND,
            student_profile_id: student,
            refund_account_rejected_at: null,
            ...refund,
          },
        ],
        error: null,
      };

      const r = await call("GET");

      expect(r.status).toBe(200);
      expect(r.body.refunds[0]).toMatchObject({
        needs_refund_account: needs,
        account_rejected: rejected,
      });
      expect(r.body.refunds[0]).not.toHaveProperty(
        "refund_account_rejected_at",
      );
      expect(r.body.orders[0]).not.toHaveProperty("user_id");
    },
  );

  test("내역이 없으면 빈 목록 둘이다", async () => {
    kit.rows.orders = { data: [], error: null };
    kit.rows.refund_requests = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ orders: [], refunds: [] });
  });

  test("주문 조회 오류는 500 이다", async () => {
    kit.rows.orders = { data: null, error: new Error("boom") };
    kit.rows.refund_requests = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("환불 신청 조회 오류는 500 이다", async () => {
    kit.rows.orders = { data: [], error: null };
    kit.rows.refund_requests = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });

  test.each([
    ["결제한 사람의 반려한 시스템 신청", { user_id: ME }, [], true],
    ["학부모의 반려한 시스템 신청", { parent_profile_id: ME }, [], true],
    ["결제하지 않은 신청 학생", {}, [], false],
    [
      "고객이 낸 반려 신청",
      { user_id: ME, created_by_system: false },
      [],
      false,
    ],
    ["반려가 아닌 신청", { user_id: ME, status: "completed" }, [], false],
    [
      "같은 주문에 새 시스템 신청이 있는 경우",
      { user_id: ME },
      [{ id: 8, status: "approved" }],
      false,
    ],
    [
      "같은 주문의 더 새 반려 신청이 있는 경우",
      { user_id: ME },
      [{ id: 8, status: "rejected" }],
      false,
    ],
  ])("REV-02#1: %s 의 can_reapply", async (_label, patch, newer, expected) => {
    const base = {
      ...REFUND,
      created_by_system: true,
      status: "rejected",
      user_id: "payer",
      parent_profile_id: "parent",
      refund_bank: null,
      refund_account_rejected_at: null,
    };
    kit.rows.orders = { data: [], error: null };
    kit.rows.refund_requests = {
      data: [
        ...newer.map((row) => ({ ...base, ...patch, ...row })),
        { ...base, ...patch },
      ],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    const mine = r.body.refunds.find((row: { id: number }) => row.id === 7);
    expect(mine.can_reapply).toBe(expected);
    expect(mine).not.toHaveProperty("user_id");
    expect(mine).not.toHaveProperty("parent_profile_id");
  });
});
