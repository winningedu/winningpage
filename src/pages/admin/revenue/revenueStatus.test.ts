// 매출 상세 줄의 상태 말(REV-01#12). 결제대기 뜻과 정산 상태 대응은 정해지지 않아 여기서 다루지 않는다.

import { describe, expect, test } from "vitest";
import { revenueStatusWord } from "./revenueStatus";

const row = (
  paid: number,
  refunded: number,
  manualRefundAvailable: boolean,
) => ({
  paid_amount: paid,
  refunded_amount: refunded,
  manual_refund_available: manualRefundAvailable,
});

describe("revenueStatusWord", () => {
  test("환불이 없으면 결제완료다", () => {
    expect(revenueStatusWord(row(8000, 0, true))).toEqual({
      label: "결제완료",
      partial: false,
    });
  });

  test("일부만 환불했으면 결제완료에 일부 환불을 덧붙인다", () => {
    expect(revenueStatusWord(row(8000, 3000, true))).toEqual({
      label: "결제완료",
      partial: true,
    });
  });

  test("전액을 환불했고 더 돌려줄 금액이 없으면 환불완료다", () => {
    expect(revenueStatusWord(row(8000, 8000, false))).toEqual({
      label: "환불완료",
      partial: false,
    });
  });

  test("수동처리가 열려 있으면(최대 환불 금액이 남아 있으면) 환불 금액이 같아도 환불완료가 아니다", () => {
    expect(revenueStatusWord(row(8000, 8000, true))).toEqual({
      label: "결제완료",
      partial: true,
    });
  });
});
