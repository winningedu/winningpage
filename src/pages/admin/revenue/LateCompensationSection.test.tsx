// 환불 신청 상세의 지연배상금 칸(REV-02#1.17, REV-02#1.18). 셈과 보낸 기록을 보이고, 카드 대금 낸 날과 송금 기록을 남긴다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  post: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

import { formatDateTimeDotted } from "@winning/core/time/format.js";
import type { RefundLateCompensation } from "@winning/shared/refund/contract.js";
import LateCompensationSection from "@/pages/admin/revenue/LateCompensationSection";

const LATE: RefundLateCompensation = {
  route: "account",
  due_date: "2026-12-04",
  card_paid_on: null,
  late_days: 10,
  amount: 411,
  counted_through: "2026-12-14",
  sent: null,
};

beforeEach(() => {
  http.patch.mockReturnValue({
    json: async () => ({ id: 7, card_bill_paid_on: "2026-12-10" }),
  });
  http.post.mockReturnValue({
    json: async () => ({
      amount: 411,
      late_days: 10,
      counted_through: "2026-12-14",
      sent_at: "2026-12-15T01:00:00Z",
      bank: "국민",
      account_masked: "**********1234",
      holder: "홍길동",
      by_name: "처리자",
    }),
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderSection(
  late: RefundLateCompensation,
  options: { completed?: boolean; canEdit?: boolean } = {},
) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <LateCompensationSection
        refundRequestId={7}
        late={late}
        completed={options.completed ?? true}
        canEdit={options.canEdit ?? true}
      />
    </QueryClientProvider>,
  );
}

const shown = () =>
  [...document.querySelectorAll("dl > div")].map((line) => [
    line.querySelector("dt")?.textContent,
    line.querySelector("dd")?.textContent,
  ]);

test("REV-02#1.17 환급 기한, 지연 일수, 지연배상금, 센 마지막 날을 보인다", () => {
  renderSection(LATE);

  expect(shown()).toEqual([
    ["환급 기한", "2026-12-04"],
    ["지연 일수", "10일"],
    ["지연배상금", "411원"],
    ["일수를 센 날", "2026-12-14"],
  ]);
});

test("REV-02#1.18 계좌이체 건에는 카드 대금 낸 날 입력이 없다", () => {
  renderSection(LATE);

  expect(screen.queryByLabelText("카드 대금 낸 날")).not.toBeInTheDocument();
});

test("REV-02#1.18 카드 건은 대금 낸 날을 날짜로 저장한다", async () => {
  renderSection({ ...LATE, route: "card", late_days: 0, amount: 0 });

  fireEvent.change(screen.getByLabelText("카드 대금 낸 날"), {
    target: { value: "2026-12-10" },
  });
  fireEvent.click(screen.getByRole("button", { name: "대금 낸 날 저장" }));

  await vi.waitFor(() =>
    expect(http.patch).toHaveBeenCalledWith(
      "admin/refund-requests/7/card-paid-on",
      {
        json: { date: "2026-12-10" },
      },
    ),
  );
});

test("REV-02#1.18 수정 권한이 없으면 입력과 기록 버튼이 없다", () => {
  renderSection({ ...LATE, route: "card" }, { canEdit: false });

  expect(screen.queryByLabelText("카드 대금 낸 날")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "지연배상금 송금 기록" }),
  ).not.toBeInTheDocument();
});

test("REV-02#1.18 은행, 계좌, 예금주를 넣어 송금 기록을 남긴다", async () => {
  renderSection(LATE);

  fireEvent.change(screen.getByLabelText("은행"), {
    target: { value: "국민" },
  });
  fireEvent.change(screen.getByLabelText("계좌번호"), {
    target: { value: "12345678901234" },
  });
  fireEvent.change(screen.getByLabelText("예금주"), {
    target: { value: "홍길동" },
  });
  fireEvent.click(screen.getByRole("button", { name: "지연배상금 송금 기록" }));

  await vi.waitFor(() =>
    expect(http.post).toHaveBeenCalledWith(
      "admin/refund-requests/7/late-compensation",
      expect.objectContaining({
        json: { bank: "국민", account: "12345678901234", holder: "홍길동" },
      }),
    ),
  );
});

test("REV-02#1.18 환급을 마치지 않았거나 보낼 돈이 0이면 송금 기록 칸이 없다", () => {
  renderSection(LATE, { completed: false });
  expect(screen.queryByLabelText("계좌번호")).not.toBeInTheDocument();
  cleanup();

  renderSection({ ...LATE, late_days: 0, amount: 0 });
  expect(screen.queryByLabelText("계좌번호")).not.toBeInTheDocument();
});

test("REV-02#1.18 보낸 기록이 있으면 송금일, 금액, 가린 계좌, 처리자를 보이고 입력은 없다", () => {
  renderSection({
    ...LATE,
    sent: {
      amount: 411,
      late_days: 10,
      counted_through: "2026-12-14",
      sent_at: "2026-12-15T01:00:00Z",
      bank: "국민",
      account_masked: "**********1234",
      holder: "홍길동",
      by_name: "처리자",
    },
  });

  expect(shown()).toEqual(
    expect.arrayContaining([
      ["송금일", formatDateTimeDotted("2026-12-15T01:00:00Z")],
      ["송금 금액", "411원"],
      ["받은 계좌", "국민 **********1234"],
      ["예금주", "홍길동"],
      ["처리자", "처리자"],
    ]),
  );
  expect(screen.queryByLabelText("계좌번호")).not.toBeInTheDocument();
});
