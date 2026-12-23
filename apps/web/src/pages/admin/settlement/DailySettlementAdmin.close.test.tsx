// 일일 정산을 마감하면 메뉴 배지와 매출 대시보드의 "일일정산 미마감 건"이 같이 갱신된다(REV-06#4.2).

import "@testing-library/jest-dom/vitest";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

vi.mock("@/pages/admin/shared/adminToast", () => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastWarning: vi.fn(),
}));

import RevenueDashboard from "@/pages/admin/revenue/RevenueDashboard";
import { settlementBadgeQuery } from "@/pages/admin/settlement/api";
import DailySettlementAdmin from "@/pages/admin/settlement/DailySettlementAdmin";
import SettlementMenuBadge from "@/pages/admin/settlement/SettlementMenuBadge";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

// ky 응답처럼 .json(schema)로 바디를 검증해 돌려준다.
const reply = (body: unknown) => ({
  json: async (schema: { parse: (value: unknown) => unknown }) =>
    schema.parse(body),
});

const day = (date: string, closed: boolean) => ({
  settlement_date: date,
  sale_amount: 20000,
  discount_amount: 2000,
  paid_amount: 18000,
  refund_amount: 0,
  net_amount: 18000,
  closed_at: closed ? "2026-12-03T00:00:00Z" : null,
  status: closed ? "closed" : "open",
  closable: !closed,
});

// 대시보드가 쓰는 미마감 일자 수는 배지와 같은 조회다. 매출 화면이 하는 대로 그 값을 대시보드에 넘긴다.
function Dashboard() {
  const { data } = useQuery(settlementBadgeQuery);
  return (
    <MemoryRouter>
      <RevenueDashboard
        rows={[]}
        refunds={[]}
        pending={{ approvalWaiting: 0, processWaiting: 0 }}
        openSettlementDays={data}
        timeZone="UTC"
        periodFrom="2026-12-01"
        periodTo="2026-12-04"
        todayYmd="2026-12-04"
      />
    </MemoryRouter>
  );
}

let openDays = 2;

beforeEach(() => {
  openDays = 2;
  http.get.mockImplementation((path: string) => {
    if (path.endsWith("/badge")) return reply({ open: openDays });
    return reply({
      items: [day("2026-12-02", false), day("2026-12-01", false)],
    });
  });
  http.post.mockImplementation(() => {
    openDays -= 1;
    return reply(day("2026-12-02", true));
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test("마감 처리를 누르면 배지와 대시보드의 미마감 건수가 같이 줄어든다", async () => {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <SectionEditAccessProvider value>
        <SettlementMenuBadge />
        <Dashboard />
        <DailySettlementAdmin />
      </SectionEditAccessProvider>
    </QueryClientProvider>,
  );

  const badgeOf = (label: HTMLElement) => label.parentElement as HTMLElement;
  expect(
    within(badgeOf(await screen.findByText("미마감 일일 정산 2일"))).getByText(
      "2",
    ),
  ).toBeInTheDocument();
  const todo = () =>
    screen.getByText("일일정산 미마감 건").closest("div") as HTMLElement;
  await waitFor(() => expect(todo()).toHaveTextContent("2"));

  fireEvent.click(
    (
      await screen.findAllByRole("button", { name: "마감 처리" })
    )[0] as HTMLElement,
  );

  expect(
    within(badgeOf(await screen.findByText("미마감 일일 정산 1일"))).getByText(
      "1",
    ),
  ).toBeInTheDocument();
  await waitFor(() =>
    expect(within(todo()).queryByText("2")).not.toBeInTheDocument(),
  );
  expect(todo()).toHaveTextContent("1");
});
