// 매출 및 결제 화면의 기간 조회는 브라우저 시간대의 하루 경계를 UTC 순간으로 바꿔 보낸다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const zone = vi.hoisted(() => ({ current: "Asia/Seoul" }));
const get = vi.hoisted(() => vi.fn());
vi.mock("@winning/core/time/zone.js", () => ({
  browserTimeZone: () => zone.current,
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get },
}));

import { addDaysYmd, dayStartUtc, ymdIn } from "@winning/core/time/day.js";
import { choosePeriod } from "@/pages/admin/revenue/periodPicker.testkit";
import RevenueAdmin from "@/pages/admin/revenue/RevenueAdmin";

beforeEach(() => {
  get.mockReset();
  get.mockImplementation((path: string) => ({
    json: async () => {
      if (path === "admin/revenue") return { items: [] };
      if (path === "admin/revenue/refunds") return { items: [] };
      if (path === "admin/revenue/sales-adjustments")
        return { adjustments: [], cancellations: [] };
      if (path === "admin/revenue/services") return { items: [] };
      return { approvalWaiting: 0, processWaiting: 0 };
    },
  }));
});

// 호출 순서는 [올해, 선택 기간, 전기] 이다. 기간을 바꾼 뒤에는 [선택 기간, 전기] 다.
function revenueRanges() {
  return get.mock.calls
    .filter(([path]) => path === "admin/revenue")
    .map(([, options]) => ({
      from: options.searchParams.from as string,
      toExclusive: options.searchParams.to as string,
    }));
}

function callRanges(suffix: string) {
  return get.mock.calls
    .filter(([path]) => path === suffix)
    .map(([, options]) => ({
      from: options.searchParams.from as string,
      toExclusive: options.searchParams.to as string,
    }));
}

function renderAt(url: string) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[url]}>
        <RevenueAdmin />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

test("전체 요약은 브라우저 시간대의 올해 1월 1일 0시부터 내일 0시 전까지 조회한다", async () => {
  zone.current = "Asia/Seoul";
  renderAt("/admin/revenue");
  await screen.findByText("조건에 맞는 매출 내역이 없습니다.");

  const today = ymdIn(new Date(), "Asia/Seoul");
  expect(revenueRanges()[0]).toEqual({
    from: dayStartUtc(`${today.slice(0, 4)}-01-01`, "Asia/Seoul"),
    toExclusive: dayStartUtc(addDaysYmd(today, 1), "Asia/Seoul"),
  });
});

async function search(from: string, to: string) {
  renderAt("/admin/revenue");
  await screen.findByText("조건에 맞는 매출 내역이 없습니다.");
  get.mockClear();
  choosePeriod(from, to);
  fireEvent.click(screen.getByRole("button", { name: "확인" }));
  await waitFor(() =>
    expect(revenueRanges().some((range) => range.from.length > 0)).toBe(true),
  );
  await screen.findByText("조건에 맞는 매출 내역이 없습니다.");
  return revenueRanges() as { from: string; toExclusive: string }[];
}

test("서울 11월 한 달은 [10-31T15:00Z, 11-30T15:00Z) 로 조회한다", async () => {
  zone.current = "Asia/Seoul";

  const ranges = await search("2026-11-01", "2026-11-30");

  // 전기는 같은 30일 앞인 10-02 ~ 10-31 이다.
  expect(ranges).toEqual([
    {
      from: "2026-10-31T15:00:00.000Z",
      toExclusive: "2026-11-30T15:00:00.000Z",
    },
    {
      from: "2026-10-01T15:00:00.000Z",
      toExclusive: "2026-10-31T15:00:00.000Z",
    },
  ]);
});

test("로스앤젤레스에서는 같은 날짜가 다른 순간으로 바뀐다", async () => {
  zone.current = "America/Los_Angeles";

  const ranges = await search("2026-11-01", "2026-11-30");

  expect(ranges).toEqual([
    {
      from: "2026-11-01T07:00:00.000Z",
      toExclusive: "2026-12-01T08:00:00.000Z",
    },
    {
      from: "2026-10-02T07:00:00.000Z",
      toExclusive: "2026-11-01T07:00:00.000Z",
    },
  ]);
});

test("상한은 23:59:59 가 아니라 다음 날 0시 미만이라 마지막 날 밤 결제를 포함한다", async () => {
  zone.current = "Asia/Seoul";

  const [range] = await search("2026-11-01", "2026-11-30");
  const lastMoment = Date.parse("2026-11-30T14:59:59.999Z");
  const nextMidnight = Date.parse("2026-11-30T15:00:00.000Z");

  expect(lastMoment).toBeGreaterThanOrEqual(Date.parse(range?.from as string));
  expect(lastMoment).toBeLessThan(Date.parse(range?.toExclusive as string));
  expect(nextMidnight).not.toBeLessThan(
    Date.parse(range?.toExclusive as string),
  );
});

test("REV-01#6.8: 전체 요약은 환불 대장도 같은 시간대의 올해 범위로 읽는다", async () => {
  zone.current = "Asia/Seoul";
  renderAt("/admin/revenue");
  await screen.findByText("조건에 맞는 매출 내역이 없습니다.");

  const today = ymdIn(new Date(), "Asia/Seoul");
  expect(callRanges("admin/revenue/refunds")).toContainEqual({
    from: dayStartUtc(`${today.slice(0, 4)}-01-01`, "Asia/Seoul"),
    toExclusive: dayStartUtc(addDaysYmd(today, 1), "Asia/Seoul"),
  });
});

test.each([
  ["Asia/Seoul", "2026-10-31T15:00:00.000Z", "2026-11-30T15:00:00.000Z"],
  [
    "America/Los_Angeles",
    "2026-11-01T07:00:00.000Z",
    "2026-12-01T08:00:00.000Z",
  ],
])(
  "REV-05#6.8: 매출취소 줄은 보는 사람의 시간대(%s) 기간으로 읽는다",
  async (tz, from, toExclusive) => {
    zone.current = tz;
    renderAt("/admin/revenue");
    await screen.findByText("조건에 맞는 매출 내역이 없습니다.");
    get.mockClear();
    choosePeriod("2026-11-01", "2026-11-30");
    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    await waitFor(() =>
      expect(
        callRanges("admin/revenue/sales-adjustments").length,
      ).toBeGreaterThan(0),
    );
    expect(callRanges("admin/revenue/sales-adjustments").at(-1)).toEqual({
      from,
      toExclusive,
    });
  },
);
