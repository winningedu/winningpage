// @vitest-environment jsdom
// 매출 행 응답을 실제 ky 클라이언트와 스키마로 검증한다. 화면 테스트는 api 를 통째로 대체해 스키마를 거치지 않는다.

import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}));

import { revenueRowsQuery } from "@/pages/admin/revenue/api";

beforeEach(() => {
  const NodeRequest = Request;
  vi.stubGlobal(
    "Request",
    class extends NodeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(
          typeof input === "string" ? new URL(input, location.href) : input,
          init,
        );
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("order_item_id 가 bigint 라 숫자로 내려와도 매출 행을 읽는다", async () => {
  const body = {
    items: [
      {
        order_item_id: 1234,
        order_id: "6f1c1c0e-4b53-4d0e-9a53-0d0f4a6f3b21",
        paid_at: "2026-11-02T03:00:00Z",
        listed_at: "2026-11-02T03:00:00Z",
        payer_name: "결제자",
        payer_email: "payer@example.com",
        payer_phone_masked: "010-****-5678",
        student_name: "학생",
        service_key: "goal",
        item_name: "목표관리",
        list_amount: 1000,
        discount_amount: 0,
        paid_amount: 1000,
        refunded_amount: 0,
        revenue_status: "normal",
        net_amount: 1000,
        method: "계좌이체",
        card_issuer_code: null,
        approve_no: null,
        easy_pay_provider: null,
        manual_refund_available: true,
        order_refunded_amount: 0,
        has_open_request: false,
        open_refund_request_id: null,
        has_ledger_row: false,
        has_cash_pending: false,
        has_live_pass: true,
        all_passes_revoked: false,
        max_refund_amount: 1000,
        status_word: "결제 완료",
        status_partial: false,
        has_processing_manual_refund: false,
        processing_manual_refund_window_key: null,
        adjusted: false,
        settlement_status: "정산대기",
      },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify(body), {
          headers: { "content-type": "application/json" },
        }),
    ),
  );

  const query = revenueRowsQuery(
    "2026-11-01T00:00:00Z",
    "2026-12-01T00:00:00Z",
  );
  const rows = await new QueryClient().fetchQuery(query);

  expect(rows.map((r) => r.order_item_id)).toEqual([1234]);
});
