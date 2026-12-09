// 매출 상세 줄의 상태 말(REV-01#12). 결제대기 뜻과 정산 상태 대응은 정해지지 않아 여기서 다루지 않는다.

import { describe, expect, test } from "vitest";
import { revenueStatusWord } from "./revenueStatus";

const row = (patch: Partial<Parameters<typeof revenueStatusWord>[0]> = {}) => ({
  order_refunded_amount: 0,
  has_open_request: false,
  has_ledger_row: false,
  has_cash_pending: false,
  has_live_pass: true,
  all_passes_revoked: false,
  max_refund_amount: 8000,
  status_word: "결제 완료",
  status_partial: false,
  has_processing_manual_refund: false,
  processing_manual_refund_window_key: null,
  ...patch,
});

describe("revenueStatusWord 결제완료와 환불대기", () => {
  test("환불이 없으면 결제완료다", () => {
    expect(revenueStatusWord(row())).toEqual({
      label: "결제완료",
      partial: false,
    });
  });

  test("일부만 환불했으면 결제완료에 일부 환불을 덧붙인다", () => {
    expect(revenueStatusWord(row({ order_refunded_amount: 3000 }))).toEqual({
      label: "결제완료",
      partial: true,
    });
  });

  test("열린 신청이 있으면 환불대기다", () => {
    expect(revenueStatusWord(row({ has_open_request: true }))).toEqual({
      label: "환불대기",
      partial: false,
    });
  });

  test("앞서 일부 환불했더라도 열린 신청이 있으면 환불대기다", () => {
    expect(
      revenueStatusWord(
        row({ has_open_request: true, order_refunded_amount: 3000 }),
      ).label,
    ).toBe("환불대기");
  });

  test("신청 없이 수동처리 현금 환급만 진행 중이면 전액이어도 결제완료다", () => {
    expect(
      revenueStatusWord(
        row({
          has_ledger_row: true,
          has_cash_pending: true,
          has_live_pass: false,
          max_refund_amount: 0,
          status_word: "결제 완료",
          status_partial: false,
          has_processing_manual_refund: false,
          processing_manual_refund_window_key: null,
        }),
      ),
    ).toEqual({ label: "결제완료", partial: false });
  });
});

describe("revenueStatusWord 환불완료", () => {
  test("주문의 이용권을 모두 거두었으면 환불완료다", () => {
    expect(
      revenueStatusWord(
        row({ all_passes_revoked: true, has_live_pass: false }),
      ),
    ).toEqual({ label: "환불완료", partial: false });
  });

  test("남은 이용권이 없고 최대 환불 금액이 0이고 대장 줄이 있으면 환불완료다", () => {
    expect(
      revenueStatusWord(
        row({
          has_live_pass: false,
          max_refund_amount: 0,
          status_word: "결제 완료",
          status_partial: false,
          has_processing_manual_refund: false,
          processing_manual_refund_window_key: null,
          has_ledger_row: true,
          order_refunded_amount: 8000,
        }),
      ),
    ).toEqual({ label: "환불완료", partial: false });
  });

  test("대장 줄이 없거나 이용권이 남았거나 최대 환불 금액이 남았으면 환불완료가 아니다", () => {
    const done = {
      has_live_pass: false,
      max_refund_amount: 0,
      status_word: "결제 완료",
      status_partial: false,
      has_processing_manual_refund: false,
      processing_manual_refund_window_key: null,
      has_ledger_row: true,
    };
    expect(
      revenueStatusWord(row({ ...done, has_ledger_row: false })).label,
    ).toBe("결제완료");
    expect(revenueStatusWord(row({ ...done, has_live_pass: true })).label).toBe(
      "결제완료",
    );
    expect(
      revenueStatusWord(row({ ...done, max_refund_amount: 1 })).label,
    ).toBe("결제완료");
  });

  test("열린 신청이 있으면 이용권을 모두 거두었어도 환불대기가 먼저다", () => {
    expect(
      revenueStatusWord(
        row({ all_passes_revoked: true, has_open_request: true }),
      ).label,
    ).toBe("환불대기");
  });
});
