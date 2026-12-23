// 일일 정산 화면(REV-06#2 to #5). 목록 칸과 상태, 마감 처리, 조회 필터, 내려받기를 본다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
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

// 게이트는 SensitiveActionGate.test.tsx 가 따로 본다. 여기서는 요청 내용을 받고 바로 승인한다.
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
import DailySettlementAdmin from "@/pages/admin/settlement/DailySettlementAdmin";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

const day = (patch: Record<string, unknown> = {}) => ({
  settlement_date: "2026-12-01",
  sale_amount: 20000,
  discount_amount: 2000,
  paid_amount: 18000,
  refund_amount: 5000,
  net_amount: 13000,
  closed_at: null,
  status: "open",
  closable: true,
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
  gate.requests = [];
  http.get.mockReturnValue(
    reply({
      items: [
        day({ settlement_date: "2026-12-03", closable: false }),
        day({ settlement_date: "2026-12-02" }),
        day({
          closed_at: "2026-12-02T01:00:00Z",
          status: "closed",
          closable: false,
        }),
      ],
    }),
  );
});

describe("DailySettlementAdmin", () => {
  test("화면 제목 아래에 마감 안내 설명 문구를 보인다", () => {
    renderDaily();

    const title = screen.getByRole("heading", { level: 1, name: "일일 정산" });
    expect(title.nextElementSibling?.textContent).toBe(
      "일자별 매출과 환불을 자동 집계합니다. 지난 날의 거래가 확정되면 마감 처리하세요.",
    );
  });

  test("칸 순서대로 줄을 그리고 미마감 줄에만 마감 처리 버튼을 둔다", async () => {
    renderDaily();
    const rows = await screen.findAllByRole("row");
    const header = within(rows[0] as HTMLElement)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent);
    expect(header).toEqual([
      "번호",
      "정산일",
      "판매금액(원)",
      "감면액(원)",
      "실납부금액(원)",
      "환불금액(원)",
      "순매출액(원)",
      "상태",
      "관리",
    ]);
    const [today, open, closed] = rows.slice(1) as HTMLElement[];
    expect(within(today as HTMLElement).getByText("미마감")).toBeTruthy();
    expect(within(today as HTMLElement).queryByRole("button")).toBeNull();
    expect(within(open as HTMLElement).getByText("미마감")).toBeTruthy();
    expect(within(open as HTMLElement).getByText("18,000")).toBeTruthy();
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

  test("마감 처리를 누르면 그 날을 마감하고 안내 문구를 띄운 뒤 목록을 다시 읽는다", async () => {
    http.post.mockReturnValue(
      reply(
        day({
          settlement_date: "2026-12-02",
          status: "closed",
          closed_at: "2026-12-03T00:00:00Z",
          closable: false,
        }),
      ),
    );
    renderDaily();
    fireEvent.click(await screen.findByRole("button", { name: "마감 처리" }));
    await vi.waitFor(() =>
      expect(toast.toastSuccess).toHaveBeenCalledWith(
        "2026-12-02 정산이 마감 처리되었습니다.",
      ),
    );
    expect(http.post).toHaveBeenCalledWith(
      "admin/settlements/daily/2026-12-02/close",
    );
    await vi.waitFor(() => expect(http.get).toHaveBeenCalledTimes(2));
  });

  test("마감이 거절되면 서버 문구로 오류를 띄운다", async () => {
    http.post.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 409,
          code: "SETTLEMENT_ALREADY_CLOSED",
          detail: "이미 마감된 날입니다. 목록을 새로 불러와 주세요.",
        });
      },
    });
    renderDaily();
    fireEvent.click(await screen.findByRole("button", { name: "마감 처리" }));
    await vi.waitFor(() =>
      expect(toast.toastError).toHaveBeenCalledWith(
        "이미 마감된 날입니다. 목록을 새로 불러와 주세요.",
      ),
    );
  });

  test("조회 권한만 있으면 마감 처리 버튼을 그리지 않는다", async () => {
    renderDaily(false);
    await screen.findByText("마감완료", { selector: "span" });
    expect(screen.queryByRole("button", { name: "마감 처리" })).toBeNull();
  });

  test("조회 기간과 상태 필터를 서버 조건으로 보내고 초기화는 둘 다 비운다", async () => {
    renderDaily();
    await screen.findByText("마감완료", { selector: "span" });
    fireEvent.change(screen.getByLabelText("시작일"), {
      target: { value: "2026-11-01" },
    });
    fireEvent.change(screen.getByLabelText("종료일"), {
      target: { value: "2026-11-30" },
    });
    fireEvent.change(screen.getByLabelText("상태"), {
      target: { value: "closed" },
    });
    await vi.waitFor(() =>
      expect(http.get).toHaveBeenLastCalledWith(
        "admin/settlements/daily",
        expect.objectContaining({
          searchParams: {
            from: "2026-11-01",
            to: "2026-11-30",
            status: "closed",
          },
        }),
      ),
    );
    expect(
      within(screen.getByLabelText("상태"))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["전체 상태", "마감완료", "미마감"]);

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect((screen.getByLabelText("시작일") as HTMLInputElement).value).toBe(
      "",
    );
    expect((screen.getByLabelText("상태") as HTMLSelectElement).value).toBe("");
    await vi.waitFor(() =>
      expect(http.get).toHaveBeenLastCalledWith(
        "admin/settlements/daily",
        expect.objectContaining({ searchParams: {} }),
      ),
    );
  });

  test("엑셀 다운로드는 게이트를 거쳐 관리 칸 없이 지금 목록을 CSV 로 내려받는다", async () => {
    renderDaily();
    await screen.findByText("마감완료", { selector: "span" });
    fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));
    expect(gate.requests[0]).toMatchObject({
      action: "download",
      resourceKey: "dailySettlement",
      rowCount: 3,
    });
    const [, rows, columns] = csv.downloadCsv.mock.calls[0] ?? [];
    expect((columns as { label: string }[]).map((c) => c.label)).toEqual([
      "번호",
      "정산일",
      "판매금액",
      "감면액",
      "실납부금액",
      "환불금액",
      "순매출액",
      "상태",
    ]);
    expect((rows as Record<string, unknown>[])[2]).toMatchObject({
      no: 3,
      settlement_date: "2026-12-01",
      status_label: "마감완료",
    });
    expect(toast.toastSuccess).toHaveBeenCalledWith(
      "CSV 파일이 다운로드되었습니다. (Excel에서 바로 열 수 있습니다)",
    );
  });

  test("내보낼 줄이 없으면 안내만 띄우고 게이트를 열지 않는다", async () => {
    http.get.mockReturnValue(reply({ items: [] }));
    renderDaily();
    await screen.findByText("등록된 데이터가 없습니다.");
    fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));
    expect(toast.toastWarning).toHaveBeenCalledWith(
      "내보낼 표 데이터가 없습니다.",
    );
    expect(gate.requests).toEqual([]);
    expect(csv.downloadCsv).not.toHaveBeenCalled();
  });
});

describe("DailySettlementAdmin 합계 행", () => {
  // 합계 행의 칸 글자. 마지막 row 가 합계 행이다.
  const totalCells = () => {
    const rows = screen.getAllByRole("row");
    return within(rows[rows.length - 1] as HTMLElement)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
  };

  test("금액 다섯 칸을 더하고 상태와 관리 칸은 비운다", async () => {
    renderDaily();
    await screen.findByText("마감완료", { selector: "span" });
    expect(totalCells()).toEqual([
      "합계",
      "60,000",
      "6,000",
      "54,000",
      "15,000",
      "39,000",
      "",
      "",
    ]);
  });

  test("상태 필터 뒤에는 걸러진 줄만 더한다", async () => {
    http.get.mockImplementation((_path, options) =>
      reply({
        items:
          options.searchParams.status === "closed"
            ? [day({ status: "closed", closable: false })]
            : [day(), day({ settlement_date: "2026-12-02" })],
      }),
    );
    renderDaily();
    await vi.waitFor(() => expect(totalCells()[1]).toBe("40,000"));
    fireEvent.change(screen.getByLabelText("상태"), {
      target: { value: "closed" },
    });
    await vi.waitFor(() => expect(totalCells()[1]).toBe("20,000"));
  });

  test("순매출 합이 음수면 그대로 보이고 경고 색을 쓴다", async () => {
    http.get.mockReturnValue(
      reply({
        items: [
          day({ net_amount: -30000 }),
          day({ settlement_date: "2026-12-02", net_amount: 13000 }),
        ],
      }),
    );
    renderDaily();
    const total = await screen.findByText("-17,000");
    expect(total.className).toContain("text-destructive");
  });

  test("줄이 없으면 합계 행을 그리지 않는다", async () => {
    http.get.mockReturnValue(reply({ items: [] }));
    renderDaily();
    await screen.findByText("등록된 데이터가 없습니다.");
    expect(screen.queryByText("합계")).toBeNull();
  });
});

// "전체 N건" 줄. 숫자가 따로 감싸져 있어 문단 전체 글자로 찾는다.
const countLines = (root: ParentNode = document.body) =>
  Array.from(root.querySelectorAll("p"))
    .map((p) => p.textContent ?? "")
    .filter((text) => /^전체 .*건$/.test(text));

describe("DailySettlementAdmin 전체 건수", () => {
  test("표 위에 줄 수를 보인다", async () => {
    renderDaily();
    await screen.findByRole("table");
    expect(countLines()).toEqual(["전체 3건"]);
  });

  test("상태 필터 뒤에는 걸러진 줄 수를 보이고, 0건이면 0을 보인다", async () => {
    http.get.mockImplementation((_path, options) =>
      reply({
        items:
          options.searchParams.status === "closed"
            ? []
            : [day(), day({ settlement_date: "2026-12-02" })],
      }),
    );
    renderDaily();
    await vi.waitFor(() => expect(countLines()).toEqual(["전체 2건"]));
    fireEvent.change(screen.getByLabelText("상태"), {
      target: { value: "closed" },
    });
    await vi.waitFor(() => expect(countLines()).toEqual(["전체 0건"]));
  });

  test("불러오는 중에는 건수를 보이지 않는다", () => {
    http.get.mockReturnValue({ json: () => new Promise(() => {}) });
    renderDaily();
    expect(countLines()).toEqual([]);
  });
});
