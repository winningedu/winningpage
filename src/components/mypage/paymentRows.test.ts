// getCashReceipt(paymentRows.ts)의 회귀 테스트(QA 시트 행310 — 현금영수증
// 보기 버튼). 폴백 없이 receiptUrl 유무만으로 버튼 노출을 결정하는 규칙이
// 핵심이라, 그 판정 자체를 순수 함수 단위로 고정한다.

import { afterEach, describe, expect, it } from "vitest";
import {
  formatApprovedAt,
  formatOrderListDate,
  getCashReceipt,
  resolveParentOrderStatus,
  resolvePendingOrderStatus,
} from "./paymentRows";

describe("getCashReceipt", () => {
  it("receiptUrl이 있으면 링크 정보를 돌려준다", () => {
    const result = getCashReceipt({
      cash_receipt: {
        type: "소득공제",
        issueNumber: "1234",
        receiptUrl: "https://example.com/receipt/1",
      },
    });
    expect(result).toEqual({
      receiptUrl: "https://example.com/receipt/1",
      type: "소득공제",
      issueNumber: "1234",
    });
  });

  it("receiptUrl이 없으면(발급 전) null이다", () => {
    expect(getCashReceipt({ cash_receipt: { type: "소득공제" } })).toBeNull();
  });

  it("receiptUrl이 빈 문자열이면 null이다", () => {
    expect(getCashReceipt({ cash_receipt: { receiptUrl: "   " } })).toBeNull();
  });

  it("cash_receipt가 null이면 null이다(카드 결제 등)", () => {
    expect(getCashReceipt({ cash_receipt: null })).toBeNull();
  });

  it("cash_receipt가 없으면(필드 자체 부재) null이다", () => {
    expect(getCashReceipt({})).toBeNull();
  });
});

// 동의만 한 주문의 상태 문구. 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가)와 (라):
// 동의 뒤 학생 신청 내역은 "학부모 동의 완료, 결제하기", 학부모 결제 내역은 "동의함(학생 결제 대기)", 학생이 결제한 주문은 학부모 결제 내역에 "학생 결제 완료".
describe("resolvePendingOrderStatus", () => {
  const consented = {
    approval_status: "approved",
    approval_method: "consent_only",
  };

  it("동의 전 주문은 보는 사람과 무관하게 승인 필요다", () => {
    const order = {
      approval_status: "requested",
      approval_method: "parent_pays",
    };
    expect(resolvePendingOrderStatus(order, "parent")).toBe(
      "enrollment_requested",
    );
    expect(resolvePendingOrderStatus(order, "student")).toBe(
      "enrollment_requested",
    );
  });

  it("학부모가 직접 결제하려고 수락한 주문은 지금 문구 그대로 결제 대기다", () => {
    const order = {
      approval_status: "approved",
      approval_method: "parent_pays",
    };
    expect(resolvePendingOrderStatus(order, "parent")).toBe(
      "enrollment_approved",
    );
    expect(resolvePendingOrderStatus(order, "student")).toBe(
      "enrollment_approved",
    );
  });

  it("동의만 한 주문은 학부모에게 동의함(학생 결제 대기), 학생에게 결제하기 문구다", () => {
    expect(resolvePendingOrderStatus(consented, "parent")).toBe(
      "parent_consented",
    );
    expect(resolvePendingOrderStatus(consented, "student")).toBe(
      "student_consent_pay",
    );
  });
});

describe("resolveParentOrderStatus", () => {
  it("학생이 결제한 주문은 학부모 결제 내역에 학생 결제 완료다", () => {
    const order = {
      id: "o1",
      status: "paid",
      approval_status: "approved",
      approval_method: "consent_only",
    };
    expect(resolveParentOrderStatus(order, [])).toBe("parent_student_paid");
  });

  it("학부모가 결제한 주문은 결제 완료 그대로다", () => {
    const order = {
      id: "o1",
      status: "paid",
      approval_status: "approved",
      approval_method: "parent_pays",
    };
    expect(resolveParentOrderStatus(order, [])).toBe("paid");
  });

  it("학생이 결제한 주문도 환불이 걸리면 환불 상태가 먼저다", () => {
    const order = {
      id: "o1",
      status: "paid",
      approval_status: "approved",
      approval_method: "consent_only",
    };
    const refund = {
      order_id: "o1",
      status: "requested",
      approval_status: "approved",
    };
    expect(resolveParentOrderStatus(order, [refund])).toBe("refund_requested");
  });
});

describe("formatApprovedAt", () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("UTC 값을 앞 10자로 자르지 않고 보는 사람 브라우저 시간대의 날짜로 보인다", () => {
    process.env.TZ = "Asia/Seoul";
    expect(formatApprovedAt("2026-11-30T16:30:00Z")).toBe("2026/12/01");
    process.env.TZ = "America/Los_Angeles";
    expect(formatApprovedAt("2026-12-01T03:00:00Z")).toBe("2026/11/30");
  });

  it("값이 없으면 대시다", () => {
    expect(formatApprovedAt(null)).toBe("-");
  });
});

describe("formatOrderListDate", () => {
  it("결제한 주문은 결제 시각의 날짜를 보인다", () => {
    process.env.TZ = "UTC";
    expect(
      formatOrderListDate({
        paid_at: "2026-12-03T00:00:00Z",
        created_at: "2026-12-01T00:00:00Z",
      }),
    ).toBe("2026/12/03");
  });

  it("결제 전이거나 입금 대기인 주문은 신청 시각(created_at)의 날짜를 보인다", () => {
    process.env.TZ = "UTC";
    expect(
      formatOrderListDate({
        paid_at: null,
        created_at: "2026-12-01T00:00:00Z",
      }),
    ).toBe("2026/12/01");
  });
});
