// 상세 목록의 검색, 결제일 기간, 필터 초기화(REV-01#15)와 내려받기(REV-01#18.3).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());
const requestAccess = vi.hoisted(() => vi.fn());
const downloadCsv = vi.hoisted(() => vi.fn());

vi.mock("@/pages/admin/shared/SensitiveActionGate", () => ({
  useSensitiveActionGate: () => ({ gate: null, requestAccess }),
}));
vi.mock("@/pages/admin/shared/csvExport", () => ({ downloadCsv }));

vi.mock("@winning/core/time/zone.js", () => ({
  browserTimeZone: () => "Asia/Seoul",
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get },
}));

import RevenueAdmin from "@/pages/admin/revenue/RevenueAdmin";

// 결제 줄의 listed_at 은 결제 일시다. 덮어쓴 paid_at 을 따라간다.
const item = (id: number, overrides: Record<string, unknown>) => ({
  order_item_id: id,
  order_id: `order-${id}`,
  paid_at: "2026-11-02T03:00:00Z",
  payer_name: `결제자${id}`,
  payer_email: null,
  student_name: `학생${id}`,
  service_key: "goal",
  item_name: `상품${id}`,
  approve_no: `AP-${id}`,
  list_amount: 1000,
  discount_amount: 0,
  paid_amount: 1000,
  refunded_amount: 0,
  revenue_status: "normal",
  net_amount: 1000,
  status_word: "결제완료",
  ...overrides,
  listed_at: overrides.paid_at ?? "2026-11-02T03:00:00Z",
});

const rows = [
  // 서울 11-01 23:59
  item(1, { student_name: "김하늘", paid_at: "2026-11-01T14:59:59Z" }),
  item(2, { order_id: "ORD-20261102-XYZ" }),
  // 서울 11-03 00:30. UTC 날짜로는 11-02 다.
  item(3, { approve_no: "77881234", paid_at: "2026-11-02T15:30:00+00:00" }),
  item(4, { item_name: "수행평가 패키지" }),
];

beforeEach(() => {
  get.mockImplementation((path: string) => ({
    json: async () => {
      if (path === "admin/revenue") return { items: rows };
      if (path === "admin/revenue/services") return { items: [] };
      if (path === "admin/revenue/sales-adjustments")
        return { adjustments: [], cancellations: [] };
      return { approvalWaiting: 0, processWaiting: 0 };
    },
  }));
});

afterEach(() => {
  cleanup();
  get.mockReset();
  vi.restoreAllMocks();
});

function Where() {
  const { search } = useLocation();
  return <output data-testid="where">{decodeURIComponent(search)}</output>;
}

async function renderAt(url = "/admin/revenue?from=2026-11-01&to=2026-11-30") {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[url]}>
        <RevenueAdmin />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("region", { name: "매출 및 결제 목록" });
}

const payers = () =>
  screen
    .queryAllByRole("cell", { name: /^결제자\d$/ })
    .map((c) => c.textContent);

const type = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name: "상세 검색" }), {
    target: { value },
  });

test.each([
  ["수강자명", "하늘", "결제자1"],
  ["주문번호", "20261102-xyz", "결제자2"],
  ["승인번호", "7788", "결제자3"],
  ["프로그램명", "수행평가", "결제자4"],
])("검색창 하나로 %s 을 찾고 입력하면 바로 바뀐다", async (_, term, payer) => {
  await renderAt();
  expect(payers()).toHaveLength(4);

  type(term);

  expect(payers()).toEqual([payer]);
  expect(screen.getByTestId("where").textContent).toContain(`q=${term}`);
});

const date = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const search = () =>
  fireEvent.click(screen.getByRole("button", { name: "조회" }));

test("결제일 기간은 조회를 눌러야 걸리고 보는 사람의 시간대 하루로 자른다", async () => {
  await renderAt();

  date("결제일 시작일", "2026-11-02");
  date("결제일 종료일", "2026-11-02");
  expect(payers()).toHaveLength(4);

  search();

  expect(payers()).toEqual(["결제자2", "결제자4"]);
  expect(screen.getByTestId("where").textContent).toContain(
    "paidFrom=2026-11-02&paidTo=2026-11-02",
  );
});

test.each([
  ["결제일 시작일", ["결제자3"]],
  ["결제일 종료일", ["결제자1", "결제자2", "결제자3", "결제자4"]],
])("%s 만 넣으면 한쪽만 건다", async (label, expected) => {
  await renderAt();

  date(label, "2026-11-03");
  search();

  expect(payers()).toEqual(expected);
});

// REV-01#15.4. 상태 탭, 검색어, 결제일 기간은 모두 함께 걸린다.
test("상태 탭, 검색어, 결제일 기간은 모두 함께 걸린다(AND)", async () => {
  const mixed = [
    item(1, { approve_no: "AP-X", status_word: "결제완료" }),
    item(2, { approve_no: "AP-X", status_word: "환불완료" }),
    item(3, {
      approve_no: "AP-Y",
      status_word: "결제완료",
    }),
    item(4, {
      approve_no: "AP-X",
      status_word: "결제완료",
      paid_at: "2026-11-10T03:00:00Z",
    }),
  ];
  get.mockImplementation((path: string) => ({
    json: async () => {
      if (path === "admin/revenue") return { items: mixed };
      if (path === "admin/revenue/sales-adjustments")
        return { adjustments: [], cancellations: [] };
      return { approvalWaiting: 0, processWaiting: 0 };
    },
  }));
  await renderAt();

  type("AP-X");
  expect(payers()).toEqual(["결제자1", "결제자2", "결제자4"]);
  fireEvent.click(screen.getByRole("tab", { name: /^결제완료/ }));
  expect(payers()).toEqual(["결제자1", "결제자4"]);
  date("결제일 종료일", "2026-11-05");
  search();
  expect(payers()).toEqual(["결제자1"]);
});

const download = () =>
  fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));

test("내려받기에는 상태 탭, 검색어, 결제일 기간이 모두 함께 걸린다", async () => {
  await renderAt("/admin/revenue?from=2026-11-01&to=2026-11-30");

  date("결제일 시작일", "2026-11-02");
  search();
  type("77881234");
  fireEvent.click(screen.getByRole("tab", { name: /^결제완료/ }));
  download();

  expect(requestAccess).toHaveBeenCalledWith(
    expect.objectContaining({ rowCount: 1 }),
  );
  requestAccess.mock.lastCall?.[0].onGranted();
  expect(downloadCsv.mock.lastCall?.[1]).toEqual([
    expect.objectContaining({ payer_name: "결제자3" }),
  ]);
});

test("필터 초기화는 검색어와 결제일 기간을 비우고 다시 조회한다", async () => {
  await renderAt(
    "/admin/revenue?from=2026-11-01&to=2026-11-30&q=7788&paidFrom=2026-11-02",
  );
  expect(payers()).toEqual(["결제자3"]);
  const reset = screen.getByRole("button", { name: "필터 초기화" });
  expect(reset.className).not.toBe(
    screen.getByRole("button", { name: "조회" }).className,
  );
  date("결제일 종료일", "2026-11-30");
  get.mockClear();

  fireEvent.click(reset);

  await waitFor(() => expect(payers()).toHaveLength(4));
  expect(screen.getByRole("searchbox", { name: "상세 검색" })).toHaveValue("");
  expect(screen.getByLabelText("결제일 시작일")).toHaveValue("");
  expect(screen.getByLabelText("결제일 종료일")).toHaveValue("");
  expect(screen.getByTestId("where").textContent).toBe(
    "?from=2026-11-01&to=2026-11-30",
  );
  expect(
    get.mock.calls.filter(([path]) => path === "admin/revenue"),
  ).toHaveLength(3);
});

test("맞는 건이 없으면 조건에 맞는 매출 내역이 없다고 알린다", async () => {
  await renderAt();

  type("없는 검색어");

  expect(
    screen.getByRole("cell", { name: "조건에 맞는 매출 내역이 없습니다." }),
  ).toBeInTheDocument();
});
