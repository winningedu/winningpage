// 매출 상세 CSV 줄(REV-01#18). 상태 칸은 화면과 같은 상태 말이다.

import { describe, expect, test } from "vitest";
import { revenueExportRow } from "@/pages/admin/revenue/revenueExport";

const base = {
  method: "카드",
  card_issuer_code: "41",
  approve_no: "A1",
  easy_pay_provider: null,
  order_refunded_amount: 0,
  has_open_request: false,
  open_refund_request_id: null,
  has_ledger_row: false,
  has_cash_pending: false,
  has_live_pass: true,
  all_passes_revoked: false,
  max_refund_amount: 8000,
  status_word: "결제완료",
  status_partial: false,
  payer_phone_masked: null as string | null,
  has_processing_manual_refund: false,
  processing_manual_refund_window_key: null,
  adjusted: false,
  settlement_status: "정산대기",
};

describe("revenueExportRow", () => {
  test("상태 칸은 화면과 같은 상태 말이다", () => {
    expect(
      revenueExportRow({ ...base, status_word: "환불대기" }).status_label,
    ).toBe("환불대기");
    expect(revenueExportRow(base).status_label).toBe("결제완료");
  });
});
