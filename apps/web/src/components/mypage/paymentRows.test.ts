// getCashReceipt(paymentRows.ts)의 회귀 테스트(QA 시트 행310 — 현금영수증
// 보기 버튼). 폴백 없이 receiptUrl 유무만으로 버튼 노출을 결정하는 규칙이
// 핵심이라, 그 판정 자체를 순수 함수 단위로 고정한다.

import { afterEach, describe, expect, it } from "vitest";
import {
  computeDiscountBreakdown,
  formatApprovedAt,
  formatOrderListDate,
  getCashReceipt,
  resolveOrderStatus,
  resolveParentOrderStatus,
  resolvePendingOrderStatus,
  sortByStatusGroup,
} from "@/components/mypage/paymentRows";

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

// 상태 말은 서버(fn_my_order_status)가 정한다. 화면은 orders.status 로 다시 정하지 않고 환불 신청의 진행(승인 대기, 반려 등)만 덧붙인다.
describe("resolveOrderStatus 서버 상태 말", () => {
  const order = (status_word: string, extra: object = {}) => ({
    id: "o1",
    status: "paid",
    status_word,
    approval_status: "approved",
    approval_method: "parent_pays",
    ...extra,
  });

  it.each([
    ["결제 완료", "paid"],
    ["일부 환불", "refund_partial"],
    ["환불 완료", "refund_completed"],
    ["환불 대기", "refund_waiting"],
    ["결제 취소", "payment_canceled"],
    ["입금 기한 만료", "deposit_expired"],
    ["결제 대기", "pending"],
  ])("상태 말 %s 는 배지 키 %s 다", (word, key) => {
    expect(resolveOrderStatus(order(word), [])).toBe(key);
  });

  it("주문 상태가 waiting_deposit 이어도 상태 말이 입금 기한 만료면 만료로 본다", () => {
    expect(
      resolveOrderStatus(
        order("입금 기한 만료", { status: "waiting_deposit" }),
        [],
      ),
    ).toBe("deposit_expired");
  });

  it("처리완료 환불 줄이 있어도 주문 상태가 아니라 상태 말을 따른다", () => {
    const done = {
      order_id: "o1",
      status: "completed",
      approval_status: "approved",
    };
    expect(resolveOrderStatus(order("결제 완료"), [done])).toBe("paid");
    expect(
      resolveOrderStatus(order("일부 환불", { status: "refunded" }), [done]),
    ).toBe("refund_partial");
  });

  it("끝난 상태 말은 진행 중인 환불 신청보다 먼저다", () => {
    const open = {
      order_id: "o1",
      status: "requested",
      approval_status: "approved",
    };
    expect(resolveOrderStatus(order("환불 완료"), [open])).toBe(
      "refund_completed",
    );
    expect(resolveOrderStatus(order("결제 완료"), [open])).toBe(
      "refund_requested",
    );
  });
});

// 서버는 열린 환불 신청이 있으면 신청 진행과 상관없이 환불 대기라고 한다. 신청 줄이 세부 배지를 정한다.
describe("resolveOrderStatus 환불 대기의 세부 배지", () => {
  const order = {
    id: "o1",
    status_word: "환불 대기",
    approval_status: "approved",
    approval_method: "parent_pays",
  };

  it("학부모 승인을 기다리는 신청이면 승인 대기 배지다", () => {
    const open = {
      order_id: "o1",
      status: "requested",
      approval_status: "requested",
    };
    expect(resolveOrderStatus(order, [open])).toBe("refund_approval_pending");
  });

  it("학부모 승인이 끝난 신청이면 환불 신청 배지다", () => {
    const open = {
      order_id: "o1",
      status: "reviewing",
      approval_status: "approved",
    };
    expect(resolveOrderStatus(order, [open])).toBe("refund_requested");
  });

  it("더 최근 줄이 끝난 신청이어도 열린 신청이 배지를 정한다", () => {
    const done = {
      order_id: "o1",
      status: "completed",
      approval_status: "approved",
    };
    const open = {
      order_id: "o1",
      status: "requested",
      approval_status: "requested",
    };
    expect(resolveOrderStatus(order, [done, open])).toBe(
      "refund_approval_pending",
    );
  });

  it("열린 신청 줄이 보이지 않으면 서버 말 그대로 환불 대기다", () => {
    expect(resolveOrderStatus(order, [])).toBe("refund_waiting");
  });
});

describe("resolveParentOrderStatus", () => {
  it("학생이 결제한 주문은 학부모 결제 내역에 학생 결제 완료다", () => {
    const order = {
      id: "o1",
      status_word: "결제 완료",
      approval_status: "approved",
      approval_method: "consent_only",
    };
    expect(resolveParentOrderStatus(order, [])).toBe("parent_student_paid");
  });

  it("학부모가 결제한 주문은 결제 완료 그대로다", () => {
    const order = {
      id: "o1",
      status_word: "결제 완료",
      approval_status: "approved",
      approval_method: "parent_pays",
    };
    expect(resolveParentOrderStatus(order, [])).toBe("paid");
  });

  it("학생이 결제한 주문도 환불이 걸리면 환불 상태가 먼저다", () => {
    const order = {
      id: "o1",
      status_word: "결제 완료",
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

// 결제 내역 목록 정렬(소유자 결정 2026-12-10): 상태 묶음 순, 같은 묶음은 신청일(created_at) 최신순.
describe("sortByStatusGroup", () => {
  const statusOf = (row: { status: string }) => row.status;

  it("할 일, 진행 중, 완료, 종료 묶음 순으로 놓는다", () => {
    const rows = [
      { status: "refund_completed", created_at: "2026-12-01T00:00:00Z" },
      { status: "paid", created_at: "2026-12-01T00:00:00Z" },
      { status: "refund_requested", created_at: "2026-12-01T00:00:00Z" },
      { status: "enrollment_requested", created_at: "2026-12-01T00:00:00Z" },
    ];
    expect(sortByStatusGroup(rows, statusOf).map(statusOf)).toEqual([
      "enrollment_requested",
      "refund_requested",
      "paid",
      "refund_completed",
    ]);
  });

  it("같은 묶음 안에서는 신청일 최신순이다", () => {
    const rows = [
      { status: "paid", created_at: "2026-11-01T00:00:00Z", name: "old" },
      {
        status: "refund_partial",
        created_at: "2026-12-01T00:00:00Z",
        name: "new",
      },
      {
        status: "parent_student_paid",
        created_at: "2026-11-15T00:00:00Z",
        name: "mid",
      },
    ];
    expect(sortByStatusGroup(rows, statusOf).map((r) => r.name)).toEqual([
      "new",
      "mid",
      "old",
    ]);
  });

  it("신청일이 같으면 입력 순서를 지킨다", () => {
    const at = "2026-12-01T00:00:00Z";
    const rows = [
      { status: "paid", created_at: at, name: "a" },
      { status: "paid", created_at: at, name: "b" },
      { status: "paid", created_at: at, name: "c" },
    ];
    expect(sortByStatusGroup(rows, statusOf).map((r) => r.name)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("모르는 상태 키는 던지지 않고 맨 뒤(종료 묶음)에 놓는다", () => {
    const rows = [
      { status: "something_new", created_at: "2026-12-05T00:00:00Z" },
      { status: "refund_completed", created_at: "2026-12-01T00:00:00Z" },
      { status: "paid", created_at: "2026-11-01T00:00:00Z" },
    ];
    expect(sortByStatusGroup(rows, statusOf).map(statusOf)).toEqual([
      "paid",
      "something_new",
      "refund_completed",
    ]);
  });
});

describe("computeDiscountBreakdown 요약 값", () => {
  it("남는 상품 할인은 장기이용 할인 줄이고, 상품 할인과 쿠폰 합을 나눠 준다", () => {
    const breakdown = computeDiscountBreakdown({
      list_amount: 20000,
      discount_amount: 5000,
      coupon_redemptions: [{ discount_amount: 3000 }],
    });

    expect(breakdown.discountRows).toEqual([
      { label: "장기이용 할인", amountText: "-2,000원" },
    ]);
    expect(breakdown.productDiscount).toBe(2000);
    expect(breakdown.couponSum).toBe(3000);
  });
});
