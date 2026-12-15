// 환불 신청 상태 라벨, 상태별 처리 버튼, 환불 금액 계산 창의 금액과 검증(REV-02#3, #5, REV-01-2#3, #4, #7, REV-04#5).

import { describe, expect, test } from "vitest";
import {
  approveButtonLabel,
  LEDGER_STATUS_OPTIONS,
  ledgerActions,
  paymentLines,
  REFUND_STATUS_OPTIONS,
  refundActions,
  refundStatusBadge,
  validateRefundSubmit,
} from "@/pages/admin/revenue/refundStatus";

const label = (options: { value: string; label: string }[], value: string) =>
  options.find((option) => option.value === value)?.label;

describe("상태 라벨", () => {
  test("여섯 상태를 기획 이름으로 보인다", () => {
    expect(
      [
        "requested",
        "reviewing",
        "approved",
        "rejected",
        "cash_pending",
        "completed",
      ].map((value) => label(REFUND_STATUS_OPTIONS, value)),
    ).toEqual(["접수", "검토중", "승인", "반려", "현금처리중", "환불완료"]);
  });

  test("이전 처리중 값도 라벨이 있다", () => {
    expect(label(REFUND_STATUS_OPTIONS, "processing")).toBe("처리중");
  });

  test("대장 상태는 처리완료와 현금처리중이다", () => {
    expect(label(LEDGER_STATUS_OPTIONS, "completed")).toBe("처리완료");
    expect(label(LEDGER_STATUS_OPTIONS, "cash_pending")).toBe("현금처리중");
  });
});

describe("상태별 버튼", () => {
  test.each([
    ["requested", ["start_review"]],
    ["reviewing", ["approve", "reject"]],
    ["approved", ["process"]],
    ["processing", ["process"]],
    ["cash_pending", ["process"]],
    ["rejected", []],
    ["completed", []],
  ])("%s 는 %j", (status, actions) => {
    expect(refundActions(status)).toEqual(actions);
  });

  test("대장의 현금처리중 줄에만 완료 처리가 있다", () => {
    expect(ledgerActions("cash_pending")).toEqual(["complete_cash"]);
    expect(ledgerActions("completed")).toEqual([]);
  });
});

describe("결제 정보", () => {
  test("정상가, 할인가, 판매가를 주문 금액에서 읽는다", () => {
    expect(
      paymentLines({
        list_amount: 10000,
        discount_amount: 2000,
        amount: 8000,
        paid_at: null,
      }),
    ).toEqual({ listPrice: 10000, discount: 2000, salePrice: 8000 });
  });

  test("정상가와 할인이 없는 주문은 값을 지어내지 않는다", () => {
    expect(
      paymentLines({
        list_amount: null,
        discount_amount: null,
        amount: 8000,
        paid_at: null,
      }),
    ).toEqual({ listPrice: null, discount: null, salePrice: 8000 });
  });
});

describe("승인 버튼과 검증", () => {
  test("버튼 글자에 최종 환불 금액을 넣는다", () => {
    expect(approveButtonLabel(8000)).toBe("8,000원 환불 승인하기");
  });

  test("환불 방법을 고르지 않으면 막는다", () => {
    expect(validateRefundSubmit({ method: null, amount: 8000 })).toBe(
      "환불 방법을 선택해주세요.",
    );
  });

  test.each([Number.NaN, -1])("금액 %s 는 막는다", (amount) => {
    expect(validateRefundSubmit({ method: "card", amount })).toBe(
      "환불 금액을 확인해주세요.",
    );
  });

  test("방법과 금액이 맞으면 통과한다", () => {
    expect(validateRefundSubmit({ method: "cash", amount: 0 })).toBeNull();
  });
});

describe("상태 Badge 색(P6)", () => {
  test.each([
    ["completed", "outline", "bg-surface-success"],
    ["approved", "outline", "bg-surface-success"],
    ["reviewing", "outline", "bg-surface-warning"],
    ["processing", "outline", "bg-surface-warning"],
    ["cash_pending", "outline", "bg-surface-warning"],
    ["requested", "outline", "bg-surface-info"],
  ])("%s 는 배경 토큰 %s 을 쓴다", (status, variant, background) => {
    const badge = refundStatusBadge(status);
    expect(badge.variant).toBe(variant);
    expect(badge.className).toContain(background);
    expect(badge.className).toContain("text-foreground");
  });

  test("반려는 destructive 다", () => {
    expect(refundStatusBadge("rejected")).toEqual({
      variant: "destructive",
      className: "",
    });
  });

  test("정정과 표에 없는 값은 배경 없는 outline 이다", () => {
    for (const status of ["corrected", "unknown"]) {
      expect(refundStatusBadge(status)).toEqual({
        variant: "outline",
        className: "",
      });
    }
  });
});
