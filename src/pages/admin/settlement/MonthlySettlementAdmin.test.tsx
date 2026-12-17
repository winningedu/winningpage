// 월별 정산 화면(REV-07). 달마다 합계를 최근 달부터 보이고, 내려받기 말고는 조작이 없다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

const toast = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastWarning: vi.fn(),
}));
vi.mock("@/pages/admin/shared/adminToast", () => toast);

const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock("@/pages/admin/shared/csvExport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/shared/csvExport")>()),
  downloadCsv: csv.downloadCsv,
}));

const gate = vi.hoisted(() => ({ requests: [] as Record<string, unknown>[] }));
vi.mock("@/pages/admin/shared/SensitiveActionGate", () => ({
  useSensitiveActionGate: () => ({
    requestAccess: (
      request: Record<string, unknown> & { onGranted: () => void },
    ) => {
      gate.requests.push(request);
      request.onGranted();
    },
    gate: null,
  }),
}));

import { ApiError } from "@/lib/http/client";
import MonthlySettlementAdmin from "@/pages/admin/settlement/MonthlySettlementAdmin";

const month = (patch: Record<string, unknown> = {}) => ({
  settlement_month: "2026-12",
  sale_amount: 20000,
  discount_amount: 2000,
  paid_amount: 18000,
  refund_amount: 5000,
  net_amount: 13000,
  note: "월말 정산 마감 예정",
  ...patch,
});

const reply = (body: unknown) => ({
  json: async (schema: { parse: (value: unknown) => unknown }) =>
    schema.parse(body),
});

function renderMonthly() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MonthlySettlementAdmin />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  gate.requests = [];
  http.get.mockReturnValue(
    reply({
      items: [
        month(),
        month({ settlement_month: "2026-11", note: "월 정산 마감 완료" }),
      ],
    }),
  );
});

describe("MonthlySettlementAdmin", () => {
  test("화면 제목 아래에 회계 보고 설명 문구를 보인다", () => {
    renderMonthly();

    const title = screen.getByRole("heading", { level: 1, name: "월별 정산" });
    expect(title.nextElementSibling?.textContent).toBe(
      "일일 정산을 월 단위로 합산합니다. 회계 보고 기준 자료로 활용하세요.",
    );
  });

  // REV-07#1.6
  test("설명 문구가 실 납부금액과 환불의 합계 자료라고 보인다", async () => {
    renderMonthly();
    await screen.findByText("2026-11");

    const note = screen.getByText(/실 납부금액 합계/);
    expect(note).toHaveTextContent("환불은 환불 처리 대장의 합계");
    expect(note).toHaveTextContent(
      "회계상 수익 금액이 아니라, 회계 담당이 수익을 정할 때 쓰는 결제와 환불의 합계 자료",
    );
  });

  test("칸 순서대로 달마다 줄을 그리고 검색, 필터, 편집 조작은 없다", async () => {
    renderMonthly();
    await screen.findByText("2026-11");
    const rows = screen.getAllByRole("row");
    expect(
      within(rows[0] as HTMLElement)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual([
      "번호",
      "정산월",
      "판매금액(원)",
      "감면액(원)",
      "실납부금액(원)",
      "환불금액(원)",
      "순매출액(원)",
      "비고",
    ]);
    expect(within(rows[1] as HTMLElement).getByText("2026-12")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("13,000")).toBeTruthy();
    expect(
      within(rows[1] as HTMLElement).getByText("월말 정산 마감 예정"),
    ).toBeTruthy();
    expect(
      within(rows[2] as HTMLElement).getByText("월 정산 마감 완료"),
    ).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(
      screen.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["엑셀 다운로드"]);
    expect(http.get).toHaveBeenCalledWith(
      "admin/settlements/monthly",
      expect.anything(),
    );
  });

  test("엑셀 다운로드는 게이트를 거쳐 월별 줄을 CSV 로 내려받는다", async () => {
    renderMonthly();
    await screen.findByText("2026-11");
    fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));
    expect(gate.requests[0]).toMatchObject({
      action: "download",
      resourceKey: "monthlySettlement",
      rowCount: 2,
    });
    const [, rows, columns] = csv.downloadCsv.mock.calls[0] ?? [];
    expect((columns as { label: string }[]).map((c) => c.label)).toEqual([
      "번호",
      "정산월",
      "판매금액",
      "감면액",
      "실납부금액",
      "환불금액",
      "순매출액",
      "비고",
    ]);
    expect((rows as Record<string, unknown>[])[1]).toMatchObject({
      no: 2,
      settlement_month: "2026-11",
      note: "월 정산 마감 완료",
    });
  });

  test("정산 시간대가 없다는 오류면 표 없이 서버 문구를 보인다", async () => {
    http.get.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 500,
          code: "SETTLEMENT_TIME_ZONE_MISSING",
          detail: "정산 시간대가 설정되지 않았어요. 운영 설정을 확인해 주세요.",
        });
      },
    });
    renderMonthly();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "정산 시간대가 설정되지 않았어요. 운영 설정을 확인해 주세요.",
    );
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("MonthlySettlementAdmin 합계 행", () => {
  // 합계 행의 칸 글자. 마지막 row 가 합계 행이다.
  const totalCells = () => {
    const rows = screen.getAllByRole("row");
    return within(rows[rows.length - 1] as HTMLElement)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
  };

  test("금액 다섯 칸을 더하고 비고 칸은 비운다", async () => {
    renderMonthly();
    await screen.findByText("2026-11");
    expect(totalCells()).toEqual([
      "합계",
      "40,000",
      "4,000",
      "36,000",
      "10,000",
      "26,000",
      "",
    ]);
  });

  test("순매출 합이 음수면 그대로 보인다", async () => {
    http.get.mockReturnValue(
      reply({
        items: [
          month({ net_amount: -30000 }),
          month({ settlement_month: "2026-11", net_amount: 13000 }),
        ],
      }),
    );
    renderMonthly();
    expect((await screen.findByText("-17,000")).className).toContain(
      "text-destructive",
    );
  });

  test("줄이 없으면 합계 행을 그리지 않는다", async () => {
    http.get.mockReturnValue(reply({ items: [] }));
    renderMonthly();
    await screen.findByText("등록된 데이터가 없습니다.");
    expect(screen.queryByText("합계")).toBeNull();
  });
});

// "전체 N건" 줄. 숫자가 따로 감싸져 있어 문단 전체 글자로 찾는다.
const countLines = (root: ParentNode = document.body) =>
  Array.from(root.querySelectorAll("p"))
    .map((p) => p.textContent ?? "")
    .filter((text) => /^전체 .*건$/.test(text));

describe("MonthlySettlementAdmin 전체 건수", () => {
  test("표 위에 줄 수를 보인다", async () => {
    renderMonthly();
    await screen.findByRole("table");
    expect(countLines()).toEqual(["전체 2건"]);
  });

  test("줄이 없으면 0건이다", async () => {
    http.get.mockReturnValue(reply({ items: [] }));
    renderMonthly();
    await screen.findByRole("table");
    expect(countLines()).toEqual(["전체 0건"]);
  });

  test("불러오는 중에는 건수를 보이지 않는다", () => {
    http.get.mockReturnValue({ json: () => new Promise(() => {}) });
    renderMonthly();
    expect(countLines()).toEqual([]);
  });
});
