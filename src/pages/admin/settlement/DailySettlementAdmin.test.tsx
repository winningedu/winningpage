// 일일 정산 화면(REV-06#2 to #5). 목록 칸과 상태, 마감 처리, 조회 필터, 내려받기를 본다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";
import DailySettlementAdmin from "./DailySettlementAdmin";

const day = (patch: Record<string, unknown> = {}) => ({
  settlement_date: "2026-12-01",
  sale_amount: 20000,
  discount_amount: 2000,
  paid_amount: 18000,
  refund_amount: 5000,
  net_amount: 13000,
  closed_at: null,
  status: "open",
  ...patch,
});

// ky 응답처럼 .json(schema)로 바디를 검증해 돌려준다.
const reply = (body: unknown) => ({
  json: async (schema: { parse: (value: unknown) => unknown }) =>
    schema.parse(body),
});

function renderDaily(canEdit = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <SectionEditAccessProvider value={canEdit}>
        <DailySettlementAdmin />
      </SectionEditAccessProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  http.get.mockReturnValue(
    reply({
      items: [
        day({ settlement_date: "2026-12-03", status: "in_progress" }),
        day({ settlement_date: "2026-12-02" }),
        day({ closed_at: "2026-12-02T01:00:00Z", status: "closed" }),
      ],
    }),
  );
});

describe("DailySettlementAdmin", () => {
  test("칸 순서대로 줄을 그리고 미마감 줄에만 마감 처리 버튼을 둔다", async () => {
    renderDaily();
    const rows = await screen.findAllByRole("row");
    const header = within(rows[0] as HTMLElement)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent);
    expect(header).toEqual([
      "번호",
      "정산일",
      "판매금액",
      "감면액",
      "실납부금액",
      "환불금액",
      "순매출액",
      "상태",
      "관리",
    ]);
    const [today, open, closed] = rows.slice(1) as HTMLElement[];
    expect(within(today as HTMLElement).getByText("진행중")).toBeTruthy();
    expect(within(today as HTMLElement).queryByRole("button")).toBeNull();
    expect(within(open as HTMLElement).getByText("미마감")).toBeTruthy();
    expect(within(open as HTMLElement).getByText("18,000원")).toBeTruthy();
    expect(
      within(open as HTMLElement).getByRole("button", { name: "마감 처리" }),
    ).toBeTruthy();
    expect(within(closed as HTMLElement).getByText("마감완료")).toBeTruthy();
    expect(within(closed as HTMLElement).queryByRole("button")).toBeNull();
    expect(http.get).toHaveBeenCalledWith(
      "admin/settlements/daily",
      expect.objectContaining({ searchParams: {} }),
    );
  });
});
