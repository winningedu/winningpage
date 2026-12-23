// 환불 신청 상세 모달의 칸(REV-02-1#1.2). 주문번호부터 상태까지, 반려사유, 관리자 메모 칸과 저장 버튼을 확인한다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

import * as zone from "@winning/core/time/zone.js";
import RefundDetailDialog from "@/pages/admin/revenue/RefundDetailDialog";

const DETAIL = {
  id: 7,
  order_id: "ORD-7",
  order_name: "학습진단 1개월",
  amount: 5000,
  adjusted: null,
  reason: "단순 변심",
  status: "requested",
  approval_status: "pending",
  reject_reason: null,
  created_at: "2026-12-02T01:30:00Z",
  admin_memo: null,
  payer_name: "QA학부모",
  student_name: "QA학생",
  account_parent_named: false,
  payer_phone: null,
  card_only: false,
  amount_fixed: false,
  account_rejected: false,
  payer_account: null,
  max_refund: 8000,
  sent_amount: null,
  provider_balance: null,
  pass_usage: null,
  refund_due_date: null,
};

let detail: Record<string, unknown> = DETAIL;

beforeEach(() => {
  vi.spyOn(zone, "browserTimeZone").mockReturnValue("Asia/Seoul");
  detail = DETAIL;
  http.get.mockImplementation(() => ({ json: async () => detail }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundDetailDialog refundRequestId={7} canEdit onClose={() => {}} />
    </QueryClientProvider>,
  );
}

const labels = () =>
  [...document.querySelectorAll("dl dt")].map((term) => term.textContent);

test("주문번호, 수강자명, 환불신청금액, 신청사유, 신청일시, 상태를 이 순서로 보인다", async () => {
  renderDialog();
  await screen.findByText("ORD-7");

  expect(labels().slice(0, 6)).toEqual([
    "주문번호",
    "수강자명",
    "환불신청금액",
    "신청사유",
    "신청일시",
    "상태",
  ]);
  expect(screen.getByText("QA학생")).toBeInTheDocument();
  expect(screen.getByText("5,000원")).toBeInTheDocument();
  expect(screen.getByText("단순 변심")).toBeInTheDocument();
  expect(screen.getByText("2026. 12. 02. 10:30")).toBeInTheDocument();
});

test("반려된 건만 반려사유를 보인다", async () => {
  detail = { ...DETAIL, status: "rejected", reject_reason: "기간 초과" };
  renderDialog();

  expect(await screen.findByText("기간 초과")).toBeInTheDocument();
  expect(labels()).toContain("반려사유");
  cleanup();

  detail = DETAIL;
  renderDialog();
  await screen.findByText("ORD-7");
  expect(labels()).not.toContain("반려사유");
});

test("관리자 메모 칸과 저장 버튼이 있다", async () => {
  renderDialog();
  await screen.findByText("ORD-7");

  expect(screen.getByRole("textbox", { name: /메모/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "저장" })).toBeInTheDocument();
});
