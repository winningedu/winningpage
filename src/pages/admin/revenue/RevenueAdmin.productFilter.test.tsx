// 매출/환불 관리 화면의 "상품별" 드롭다운(REV-01#3)과 정산상태 필터(REV-01#15).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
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

const item = (id: number, service: string, amount: number, name?: string) => ({
  order_item_id: id,
  order_id: `o-${id}`,
  paid_at: "2026-11-02T03:00:00Z",
  listed_at: "2026-11-02T03:00:00Z",
  payer_name: `결제자${id}`,
  payer_email: null,
  student_name: `학생${id}`,
  service_key: service,
  item_name: name ?? `${service} 상품`,
  list_amount: amount,
  discount_amount: 0,
  paid_amount: amount,
  refunded_amount: 0,
  revenue_status: "normal",
  net_amount: amount,
  status_word: "결제완료",
  settlement_status: "정산대기",
});

const SERVICES = [
  { key: "diag", label: "학습진단" },
  { key: "goal", label: "목표관리" },
  { key: "mentor", label: "콜멘토서비스" },
  { key: "special", label: "위닝 패키지" },
];

let rows: unknown[] = [];
let periodRows: unknown[] | null = null;
let services = SERVICES;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T03:00:00Z"));
  rows = [item(1, "goal", 1000), item(2, "diag", 2000)];
  periodRows = null;
  services = SERVICES;
  get.mockImplementation(
    (path: string, options?: { searchParams: { from: string } }) => ({
      json: async () => {
        if (path === "admin/revenue") {
          // 올해 조회는 서울 1월 1일 0시부터다.
          const isYear = options?.searchParams.from.startsWith("2025-12-31");
          return { items: !isYear && periodRows ? periodRows : rows };
        }
        if (path === "admin/revenue/services") return { items: services };
        if (path === "admin/revenue/refunds")
          return {
            items: [
              {
                order_id: "o-2",
                service_key: "diag",
                status: "completed",
                refund_amount: 500,
                processed_at: "2026-11-03T03:00:00Z",
              },
            ],
          };
        if (path === "admin/revenue/sales-adjustments")
          return {
            adjustments: [
              { service_key: "diag", before_paid: 100, after_paid: 300 },
            ],
            cancellations: [
              { order_id: "o-9", service_key: "goal", amount: 300 },
              { order_id: "o-9", service_key: "diag", amount: 700 },
            ],
          };
        return { approvalWaiting: 0, processWaiting: 0 };
      },
    }),
  );
});

afterEach(() => {
  cleanup();
  get.mockReset();
  requestAccess.mockReset();
  downloadCsv.mockReset();
  vi.useRealTimers();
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
  await waitFor(() =>
    expect(within(dropdown()).getAllByRole("option").length).toBeGreaterThan(1),
  );
}

const dropdown = () => screen.getByRole("combobox", { name: "상품별" });
const choose = (value: string) =>
  fireEvent.change(dropdown(), { target: { value } });
const optionNames = (select: HTMLElement) =>
  within(select)
    .getAllByRole("option")
    .map((option) => option.textContent);
const payers = () =>
  screen
    .queryAllByRole("cell", { name: /^결제자\d$/ })
    .map((cell) => cell.textContent);
const dashboard = () =>
  within(document.querySelector("[data-print-root]") as HTMLElement);
const share = () =>
  dashboard().getByText("프로그램별 매출 비중").parentElement as HTMLElement;
const overviewSales = () =>
  screen.getByRole("heading", { name: "주간 / 월간 / 연간 매출" })
    .parentElement as HTMLElement;
const summaryRow = (label: string) =>
  dashboard().getByRole("cell", { name: label }).closest("tr") as HTMLElement;
const summaryAmount = (label: string) =>
  within(summaryRow(label)).getAllByRole("cell")[2]?.textContent;

test("REV-01#3.1, REV-01#3.3: 상품별 드롭다운의 값은 전체와 매출 줄에 있는 분류이고 상품 이름으로 보인다", async () => {
  await renderAt();

  // mentor, special 은 매출 줄이 없어 고를 수 없다.
  expect(optionNames(dropdown())).toEqual(["전체", "학습진단", "목표관리"]);
  expect(dropdown()).toHaveValue("");
});

test("REV-01#3.4: 프로그램 7종과 패키지 분류가 각각 한 값으로 보인다", async () => {
  const names = [
    "학습진단",
    "목표관리",
    "수행평가",
    "성장설계",
    "자기평가",
    "심화탐구",
    "콜멘토서비스",
    "위닝 패키지",
  ];
  services = names.map((label, index) => ({ key: `key${index}`, label }));
  rows = services.map(({ key }, index) => item(index + 1, key, 1000));
  await renderAt();

  expect(optionNames(dropdown())).toEqual(["전체", ...names]);
});

test("REV-01#3.6: 패키지 상품은 나누지 않고 그 분류 한 줄에 전액을 센다", async () => {
  rows = [item(1, "goal", 1000), item(2, "special", 9000, "위닝 패키지")];
  await renderAt();

  choose("special");

  expect(payers()).toEqual(["결제자2"]);
  expect(share()).toHaveTextContent("위닝 패키지9,000원");
  expect(share()).not.toHaveTextContent("goal 상품");
});

test("REV-01#3.5: 드롭다운은 전체 요약, 카드, 비중, 집계, 상세 목록, 상태 탭 건수를 거른다", async () => {
  await renderAt();
  expect(overviewSales()).toHaveTextContent("연간3,000원");

  choose("goal");

  expect(overviewSales()).toHaveTextContent("연간1,000원");
  expect(
    dashboard().getByText("선택기간 매출").parentElement,
  ).toHaveTextContent("1,000원");
  // 환불은 diag 줄이라 goal 에는 0원이다.
  expect(
    dashboard().getByText("선택기간 환불(환불 완료)").parentElement,
  ).toHaveTextContent("0원");
  expect(share()).not.toHaveTextContent("diag 상품");
  expect(summaryAmount("총 매출")).toBe("1,000");
  expect(summaryAmount("매출조정")).toBe("0");
  expect(summaryAmount("매출취소")).toBe("300");
  expect(payers()).toEqual(["결제자1"]);
  expect(screen.getByRole("tab", { name: "전체(1)" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "결제완료(1)" })).toBeInTheDocument();
  expect(screen.getByTestId("where")).toHaveTextContent("service=goal");
});

test("REV-01#4.2: 전체 요약은 선택 기간에 줄이 없어도 보이고 드롭다운을 따른다", async () => {
  periodRows = [];
  await renderAt();

  choose("diag");

  expect(overviewSales()).toHaveTextContent("연간2,000원");
});

test("REV-01#3.7, REV-01#1.7: 프로그램은 드롭다운 한 곳에서만 고르고 결제수단, 승인번호, 연락처 칸과 필터 초기화가 있다", async () => {
  await renderAt();

  expect(
    screen.queryByRole("combobox", { name: /프로그램|서비스/ }),
  ).toBeNull();
  expect(screen.getAllByRole("combobox", { name: "상품별" })).toHaveLength(1);
  for (const name of ["연락처", "결제수단", "승인번호"]) {
    expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
  }
  expect(
    screen.getByRole("button", { name: "필터 초기화" }),
  ).toBeInTheDocument();
});

test("REV-01#18.3: 내려받는 줄도 드롭다운을 따른다", async () => {
  await renderAt("/admin/revenue?from=2026-11-01&to=2026-11-30&service=diag");

  fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));
  requestAccess.mock.calls[0]?.[0].onGranted();

  await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
  expect(
    downloadCsv.mock.calls[0]?.[1].map(
      (row: { payer_name: string }) => row.payer_name,
    ),
  ).toEqual(["결제자2"]);
});

test("REV-01#9.3: 프로그램별 매출 비중은 상품명으로 묶고 패키지는 그 상품 이름의 한 줄이다", async () => {
  rows = [
    item(1, "special", 1000, "위닝 패키지"),
    item(2, "special", 3000, "위닝 패키지"),
  ];
  await renderAt();

  expect(within(share()).getAllByText("위닝 패키지")).toHaveLength(1);
  expect(share()).toHaveTextContent("위닝 패키지4,000원");
});

const settled = (id: number, settlement: string) => ({
  ...item(id, id === 3 ? "diag" : "goal", 1000),
  settlement_status: settlement,
  status_word: settlement === "매출취소" ? "매출취소" : "결제완료",
});
const settlement = () => screen.getByRole("combobox", { name: "정산상태" });
const chooseSettlement = (value: string) =>
  fireEvent.change(settlement(), { target: { value } });
const threeRows = () => [
  settled(1, "정산대기"),
  settled(2, "정산완료"),
  settled(3, "매출취소"),
];

test("REV-01#15.2: 정산상태 필터는 정산대기, 정산완료, 매출취소이고 상품별 드롭다운과 함께 걸린다", async () => {
  rows = threeRows();
  await renderAt();
  expect(optionNames(settlement())).toEqual([
    "전체",
    "정산대기",
    "정산완료",
    "매출취소",
  ]);

  chooseSettlement("정산완료");
  expect(payers()).toEqual(["결제자2"]);
  expect(screen.getByTestId("where")).toHaveTextContent("settlement=정산완료");

  chooseSettlement("매출취소");
  expect(payers()).toEqual(["결제자3"]);
  choose("goal");
  expect(payers()).toEqual([]);
});

test("REV-01#15.5: 필터 초기화는 검색어, 정산상태, 결제일 기간을 비우고 상품별 드롭다운은 둔다", async () => {
  rows = threeRows();
  await renderAt(
    "/admin/revenue?from=2026-11-01&to=2026-11-30&service=goal&settlement=정산완료&q=학생2&paidFrom=2026-11-02",
  );
  expect(payers()).toEqual(["결제자2"]);
  const reset = screen.getByRole("button", { name: "필터 초기화" });
  expect(reset.className).not.toBe(
    screen.getByRole("button", { name: "조회" }).className,
  );

  fireEvent.click(reset);

  await waitFor(() => expect(payers()).toEqual(["결제자1", "결제자2"]));
  expect(settlement()).toHaveValue("");
  expect(dropdown()).toHaveValue("goal");
  expect(screen.getByRole("searchbox", { name: "상세 검색" })).toHaveValue("");
  expect(screen.getByLabelText("결제일 시작일")).toHaveValue("");
  expect(screen.getByTestId("where")).toHaveTextContent(
    /^\?from=2026-11-01&to=2026-11-30&service=goal$/,
  );
});

test("REV-01#18.3: 내려받는 줄에 상태 탭, 검색어, 결제일 기간, 드롭다운, 정산상태가 모두 걸린다", async () => {
  // 각 줄은 결제자1 과 조건 하나만 다르다.
  const match = { ...settled(1, "정산완료"), student_name: "김하늘" };
  const other = (id: number, patch: Record<string, unknown>) => ({
    ...match,
    order_item_id: id,
    order_id: `o-${id}`,
    payer_name: `결제자${id}`,
    ...patch,
  });
  rows = [
    match,
    other(2, { status_word: "환불완료" }),
    other(3, { student_name: "박바다" }),
    other(4, { listed_at: "2026-11-20T03:00:00Z" }),
    other(5, { service_key: "diag" }),
    other(6, { settlement_status: "정산대기" }),
  ];
  await renderAt(
    "/admin/revenue?from=2026-11-01&to=2026-11-30&status=결제완료&q=하늘&paidTo=2026-11-10&service=goal&settlement=정산완료",
  );

  fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));
  requestAccess.mock.calls[0]?.[0].onGranted();

  expect(
    downloadCsv.mock.calls[0]?.[1].map(
      (row: { payer_name: string }) => row.payer_name,
    ),
  ).toEqual(["결제자1"]);
});

test("REV-01#3.3: 결제대기 줄에만 있는 분류는 매출 줄이 아니라 고를 수 없다", async () => {
  rows = [
    item(1, "goal", 1000),
    { ...item(2, "mentor", 1000), status_word: "결제대기" },
  ];
  await renderAt();

  expect(optionNames(dropdown())).toEqual(["전체", "목표관리"]);
});
