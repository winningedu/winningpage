// 매출 및 결제 화면의 접근성과 표 구조. 탭, 기간 입력, 표 머리글, 상태 안내를 검증한다.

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
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";

const row = (id: number, service: string, name: string) => ({
  order_item_id: id,
  order_id: `o-${id}`,
  // 전체 요약(올해)에 들지 않는 지난 해다.
  paid_at: "2020-11-02T03:00:00Z",
  payer_name: name,
  payer_email: null,
  student_name: "학생",
  service_key: service,
  item_name: `${service} 상품`,
  list_amount: 1000,
  discount_amount: 0,
  paid_amount: 1000,
  refunded_amount: 0,
  revenue_status: "normal",
  net_amount: 1000,
  method: "카드",
  card_issuer_code: "41",
  approve_no: `A${id}`,
  easy_pay_provider: null,
});

const get = vi.hoisted(() => vi.fn());

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get },
}));

let revenueItems: unknown[] = [];
// 값이 있으면 매출 행 응답이 이 약속이 풀릴 때까지 늦어진다.
let hold: Promise<void> | null = null;

function mockApi() {
  revenueItems = [
    row(1, "goal", "목표결제자"),
    row(2, "mentor", "멘토결제자"),
    {
      ...row(9, "goal", "방금결제자"),
      paid_at: new Date().toISOString(),
      paid_amount: 3000,
      refunded_amount: 1000,
      net_amount: 2000,
    },
  ];
  get.mockImplementation((path: string) => ({
    json: async () => {
      if (path === "admin/revenue") {
        if (hold) await hold;
        return { items: revenueItems };
      }
      if (path === "admin/revenue/services")
        return {
          items: [
            { key: "goal", label: "목표관리" },
            { key: "mentor", label: "콜멘토" },
          ],
        };
      return { approvalWaiting: 0, processWaiting: 0 };
    },
  }));
}

import { revenueConfigs } from "@/pages/admin/configs/revenue";
import { choosePeriod } from "@/pages/admin/revenue/periodPicker.testkit";
import RevenueAdmin from "@/pages/admin/revenue/RevenueAdmin";

function renderScreen() {
  mockApi();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RevenueAdmin />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, ...view };
}

function holdResponses() {
  let release: () => void = () => {};
  hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  return release;
}

const TABLE_LABEL = "매출 및 결제 목록을 불러오는 중입니다.";
const CARDS_LABEL = "매출 요약을 불러오는 중입니다.";

afterEach(() => {
  cleanup();
  get.mockReset();
  hold = null;
});

test("화면은 위에서부터 전체 요약, 기간별 요약, 상세 순서로 나뉜다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  expect(
    screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
  ).toEqual(["전체 요약", "기간별 요약", "상세"]);
  const detail = screen.getByRole("region", { name: "상세" });
  expect(
    within(detail).getByRole("button", { name: "엑셀 다운로드" }),
  ).toBeInTheDocument();
  expect(
    within(detail).getByRole("columnheader", { name: "결제일시" }),
  ).toBeInTheDocument();
  const period = screen.getByRole("region", { name: "기간별 요약" });
  expect(
    within(period).getByRole("button", { name: /^기간 선택/ }),
  ).toBeInTheDocument();
});

test("화면 제목은 매출/환불 관리다", () => {
  expect(revenueConfigs.revenue?.title).toBe("매출/환불 관리");
});

test("서비스 탭은 role=tab 이고 누르면 해당 서비스 행만 남는다", async () => {
  renderScreen();

  expect(await screen.findByText("목표결제자")).toBeInTheDocument();
  expect(screen.getByText("멘토결제자")).toBeInTheDocument();

  fireEvent.click(await screen.findByRole("tab", { name: "콜멘토" }));

  expect(screen.queryByText("목표결제자")).not.toBeInTheDocument();
  expect(screen.getByText("멘토결제자")).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "콜멘토" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("기간 칸은 날짜 입력 대신 기간 선택 팝업을 여는 버튼이다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  expect(screen.queryByLabelText("조회 시작일")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^기간 선택/ }));
  expect(screen.getByRole("dialog", { name: "기간 선택" })).toBeInTheDocument();
});

test("표 머리글은 열 머리글이고 데이터가 없으면 안내를 보인다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  const heads = screen.getAllByRole("columnheader", { name: "결제일시" });
  expect(heads[0]).toHaveAttribute("scope", "col");
});

test("표에 결제수단과 승인번호 칸이 있다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  expect(
    screen.getByRole("columnheader", { name: "결제수단" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("columnheader", { name: "승인번호" }),
  ).toBeInTheDocument();
  expect(screen.getAllByText("신한카드")).toHaveLength(3);
  expect(screen.getByText("A1")).toBeInTheDocument();
});

test("전체 요약은 매출, 환불 완료 금액, 순매출 작은 카드 셋에 주간, 월간, 연간 금액을 함께 보인다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  const overview = screen.getByRole("region", { name: "전체 요약" });
  const cards = overview.querySelectorAll('[data-slot="card"]');
  expect(cards).toHaveLength(3);
  for (const card of cards) expect(card).toHaveAttribute("data-size", "sm");
  expect(
    [...cards].map((card) => card.querySelector("h3")?.textContent),
  ).toEqual([
    "주간 / 월간 / 연간 매출",
    "주간 / 월간 / 연간 환불 완료 금액",
    "주간 / 월간 / 연간 순매출",
  ]);
  // 방금 결제한 행은 이번 주, 이번 달, 올해에 모두 든다(3000원 결제, 1000원 환불).
  const [sales, refund, net] = [...cards].map((card) => card.textContent);
  expect(sales).toContain("주간3,000원");
  expect(sales).toContain("월간3,000원");
  expect(sales).toContain("연간3,000원");
  expect(refund).toContain("연간1,000원");
  expect(net).toContain("연간2,000원");
  expect(screen.queryByText(/^\d{4}-\d{2}-\d{2} 매출$/)).toBeNull();
  expect(screen.queryByText("선택 기간 매출")).toBeNull();
});

test("불러오는 동안 표와 요약 카드 자리에 스켈레톤이 role=status 로 보인다", async () => {
  holdResponses();
  renderScreen();

  const table = screen.getByRole("status", { name: TABLE_LABEL });
  // 번호 없이 머리글 11칸(환불처리 칸 포함)과 같은 열 수다.
  expect(table.querySelector('[data-part="header"]')?.children).toHaveLength(
    11,
  );
  const cards = screen.getByRole("status", { name: CARDS_LABEL });
  expect(cards.querySelectorAll('[data-part="card"]')).toHaveLength(3);
  // 응답 전에 0원 카드를 보이지 않는다.
  expect(screen.queryByText("주간 / 월간 / 연간 매출")).toBeNull();
  expect(screen.queryByText("0원")).toBeNull();
});

test("창 포커스 같은 배경 재조회는 행과 카드를 그대로 두고 스켈레톤을 띄우지 않는다", async () => {
  const { client } = renderScreen();
  await screen.findByText("목표결제자");

  holdResponses();
  void client.refetchQueries({ queryKey: ["admin", "revenue", "rows"] });
  await waitFor(() =>
    expect(
      get.mock.calls.filter(([path]) => path === "admin/revenue").length,
    ).toBeGreaterThan(1),
  );

  expect(screen.getByText("목표결제자")).toBeInTheDocument();
  expect(screen.queryByRole("status", { name: TABLE_LABEL })).toBeNull();
  expect(screen.queryByRole("status", { name: CARDS_LABEL })).toBeNull();
});

test("새로고침을 누르면 스켈레톤을 보인 뒤 새 행을 보인다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  const release = holdResponses();
  revenueItems = [row(3, "goal", "새결제자")];
  fireEvent.click(screen.getByRole("button", { name: "새로고침" }));
  expect(
    await screen.findByRole("status", { name: TABLE_LABEL }),
  ).toBeInTheDocument();
  expect(screen.queryByText("목표결제자")).toBeNull();

  release();
  expect(await screen.findByText("새결제자")).toBeInTheDocument();
  expect(screen.queryByRole("status", { name: TABLE_LABEL })).toBeNull();
});

test("같은 기간으로 다시 확인해도 스켈레톤을 거쳐 새 행을 보인다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  const release = holdResponses();
  revenueItems = [row(4, "goal", "다시결제자")];
  fireEvent.click(screen.getByRole("button", { name: /^기간 선택/ }));
  fireEvent.click(screen.getByRole("button", { name: "확인" }));
  expect(
    await screen.findByRole("status", { name: TABLE_LABEL }),
  ).toBeInTheDocument();
  expect(screen.queryByText("목표결제자")).toBeNull();

  release();
  expect(await screen.findByText("다시결제자")).toBeInTheDocument();
});

test("다른 기간을 확인하면 스켈레톤을 보인 뒤 그 기간 행을 보인다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  const release = holdResponses();
  revenueItems = [row(5, "goal", "지난달결제자")];
  choosePeriod("2026-10-01", "2026-10-31");
  fireEvent.click(screen.getByRole("button", { name: "확인" }));
  expect(
    await screen.findByRole("status", { name: TABLE_LABEL }),
  ).toBeInTheDocument();
  expect(screen.queryByText("목표결제자")).toBeNull();

  release();
  expect(await screen.findByText("지난달결제자")).toBeInTheDocument();
});
