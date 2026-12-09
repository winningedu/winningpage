// 결제 승인 계약: 토스가 null 로 돌려주는 결제수단 필드를 응답 스키마가 받아야 한다.

import { describe, expect, test } from "vitest";
import { confirmPaymentResponse } from "./confirm-payment.js";

const EASY_PAY_RESPONSE = {
  status: "DONE",
  method: "간편결제",
  card: null,
  virtualAccount: null,
  cashReceipt: null,
  easyPay: { provider: "카카오페이" },
  totalAmount: 10000,
  vat: 909,
  approvedAt: "2026-12-08T22:07:01+09:00",
  requestedAt: "2026-12-08T22:06:34+09:00",
  access: { ok: true, granted: ["x"] },
};

describe("confirmPaymentResponse", () => {
  test("간편결제 응답의 card, virtualAccount, cashReceipt 가 null 이어도 통과한다", () => {
    expect(confirmPaymentResponse.safeParse(EASY_PAY_RESPONSE).success).toBe(
      true,
    );
  });

  test("카드 결제 응답의 easyPay, approvedAt, method 가 null 이어도 통과한다", () => {
    const parsed = confirmPaymentResponse.safeParse({
      ...EASY_PAY_RESPONSE,
      method: null,
      approvedAt: null,
      easyPay: null,
      card: { cardType: "신용", issuerCode: "11" },
    });
    expect(parsed.success).toBe(true);
  });
});
