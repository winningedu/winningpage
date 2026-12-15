// 결제 내역 계약: 토스가 null 로 돌려주는 하위 객체를 응답 스키마가 받아야 한다.

import { describe, expect, test } from "vitest";
import { myOrdersResponse } from "#shared/mypage/orders.js";

const WAITING_DEPOSIT_ORDER = {
  id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 10000,
  created_at: "2026-12-09T01:00:00Z",
  paid_at: null,
  status: "waiting_deposit",
  approval_status: "approved",
  approval_method: "parent_pays",
  reject_reason: null,
  method: "가상계좌",
  vat: 909,
  card: null,
  virtual_account: {
    customerName: "홍길동",
    dueDate: "2026-12-12T23:59:59+09:00",
    bank: "신한",
    bankCode: "88",
    accountNumber: "110123456789",
    refundReceiveAccount: null,
  },
  easy_pay: null,
  cash_receipt: null,
  approved_at: "2026-12-09T10:00:00+09:00",
  order_items: [],
  list_amount: 10000,
  discount_amount: 0,
  coupon_redemptions: [],
  payer_notice_state: null,
  status_word: "결제 대기",
  refunded_amount: 0,
  max_refund_amount: 0,
};

describe("myOrdersResponse", () => {
  test("입금 대기 가상계좌 주문의 refundReceiveAccount 가 null 이어도 통과한다", () => {
    const parsed = myOrdersResponse.safeParse({
      orders: [WAITING_DEPOSIT_ORDER],
      refunds: [],
    });
    expect(parsed.success).toBe(true);
  });
});
