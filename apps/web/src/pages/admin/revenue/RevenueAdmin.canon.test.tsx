// 매출 화면이 기획 문서의 줄을 그대로 지키는지 확인한다(REV-01#1.8, #4.2, #5.2, #5.4, #13.3, #13.8, #18.2, REV-01-1#6.1).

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
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { choosePeriod } from "@/pages/admin/revenue/periodPicker.testkit";

const get = vi.hoisted(() => vi.fn());

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get },
}));

vi.mock("@/lib/adminAccessLog", () => ({
  verifyAdminPassword: async () => ({ ok: true }),
  writeAdminAccessLog: async () => ({ ok: true }),
}));

import RevenueAdmin from "@/pages/admin/revenue/RevenueAdmin";

const row = (id: number, patch: Record<string, unknown>) => ({
  order_item_id: id,
  order_id: `o-${id}`,
  paid_at: "2026-11-10T12:00:00Z",
  payer_name: `결제자${id}`,
  payer_email: null,
  payer_phone_masked: null,
  student_name: `학생${id}`,
  service_key: "goal",
  item_name: `상품${id}`,
  list_amount: 10000,
  discount_amount: 2000,
  paid_amount: 8000,
  refunded_amount: 0,
  revenue_status: "normal",
  net_amount: 8000,
  method: "카드",
  card_issuer_code: "41",
  approve_no: `A${id}`,
  easy_pay_provider: null,
  manual_refund_available: false,
  order_refunded_amount: 0,
  has_open_request: false,
  open_refund_request_id: null,
  has_ledger_row: false,
  has_cash_pending: false,
  has_live_pass: true,
  all_passes_revoked: false,
  max_refund_amount: 8000,
  status_word: "결제완료",
  status_partial: false,
  has_processing_manual_refund: false,
  processing_manual_refund_window_key: null,
  adjusted: false,
  settlement_status: "정산대기",
  ...patch,
});

// 오늘은 2026-11-18 이다. 이번 달 행 하나와 지난 달 행 하나를 둔다.
let items: ReturnType<typeof row>[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T12:00:00Z"));
  items = [
    row(1, { payer_name: "김부모", student_name: "김학생" }),
    row(2, {
      paid_at: "2026-10-15T12:00:00Z",
      payer_name: "박학생",
      student_name: "박학생",
      list_amount: 5000,
      discount_amount: 0,
      paid_amount: 5000,
      net_amount: 5000,
    }),
  ];
  get.mockImplementation(
    (
      path: string,
      options?: { searchParams?: { from: string; to: string } },
    ) => ({
      json: async () => {
        if (path === "admin/revenue") {
          const { from = "", to = "" } = options?.searchParams ?? {};
          return {
            items: items.filter(
              (item) =>
                Date.parse(item.paid_at) >= Date.parse(from) &&
                Date.parse(item.paid_at) < Date.parse(to),
            ),
          };
        }
        if (path === "admin/revenue/refunds") return { items: [] };
        if (path === "admin/revenue/services") return { items: [] };
        if (path === "admin/revenue/sales-adjustments")
          return { adjustments: [], cancellations: [] };
        return { approvalWaiting: 0, processWaiting: 0 };
      },
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  get.mockReset();
});

function renderScreen() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <RevenueAdmin />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const detailTable = () =>
  within(screen.getByRole("region", { name: "매출 및 결제 목록" }));

const overviewValues = (title: string) =>
  within(
    screen.getByRole("heading", { name: title }).parentElement as HTMLElement,
  )
    .getAllByRole("definition")
    .map((value) => value.textContent);

async function changePeriod(from: string, to: string) {
  choosePeriod(from, to);
  fireEvent.click(screen.getByRole("button", { name: "확인" }));
}

describe("기본 기간(REV-01#5.2, REV-01-1#6.1)", () => {
  test("처음 열면 이번 달 1일부터 오늘까지가 골라져 있다", async () => {
    renderScreen();
    await screen.findByText("김부모");

    expect(
      screen.getByRole("button", { name: /^기간 선택/ }),
    ).toHaveTextContent("2026-11-01 ~ 2026-11-18");
    expect(screen.queryByText("박학생")).toBeNull();
  });
});

describe("전체 요약과 기간별 요약(REV-01#4.2, #5.4)", () => {
  test("전체 요약은 기간을 바꿔도 그대로다", async () => {
    renderScreen();
    await screen.findByText("김부모");
    const before = overviewValues("주간 / 월간 / 연간 매출");
    expect(before).toEqual(["0원", "8,000원", "13,000원"]);

    await changePeriod("2026-10-10", "2026-10-20");
    await screen.findAllByText("박학생");

    expect(overviewValues("주간 / 월간 / 연간 매출")).toEqual(before);
  });

  test("기간을 바꾸면 카드와 차트가 그 기간으로 바뀐다", async () => {
    renderScreen();
    await screen.findByText("김부모");
    expect(document.querySelector('[title^="2026-11-10"]')).not.toBeNull();
    expect(document.querySelector('[title^="2026-10-15"]')).toBeNull();

    await changePeriod("2026-10-10", "2026-10-20");
    await screen.findAllByText("박학생");

    expect(document.querySelector('[title^="2026-10-15"]')).not.toBeNull();
    expect(document.querySelector('[title^="2026-11-10"]')).toBeNull();
    const kpiCards = [
      ...document.querySelectorAll(
        '[data-print-root] [data-slot="card"][data-size="sm"]',
      ),
    ].map((card) => card.textContent);
    expect(kpiCards.some((text) => text?.includes("5,000원"))).toBe(true);
    expect(kpiCards.some((text) => text?.includes("8,000원"))).toBe(false);
  });
});

describe("상세 표의 칸(REV-01#1.8, #13.3, #13.8)", () => {
  test("보호자 칸과 보호자 검색이 없다", async () => {
    renderScreen();
    await screen.findByText("김부모");

    for (const header of detailTable().getAllByRole("columnheader"))
      expect(header.textContent).not.toMatch(/보호자/);
    expect(screen.queryByRole("textbox", { name: /보호자/ })).toBeNull();
    for (const box of screen.queryAllByRole("textbox"))
      expect(box.getAttribute("placeholder") ?? "").not.toMatch(/보호자/);
  });

  test("결제자와 이용 학생을 따로 보이고 학생이 직접 결제하면 같은 이름이다", async () => {
    items = items.map((item) => ({
      ...item,
      paid_at: "2026-11-10T12:00:00Z",
    }));
    renderScreen();
    await screen.findByText("김부모");

    const headers = detailTable()
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    const payer = headers.indexOf("결제자");
    const student = headers.indexOf("이용 학생");
    expect(payer).toBeGreaterThanOrEqual(0);
    expect(student).toBeGreaterThan(payer);
    const cellsOf = (name: string) =>
      within(
        screen.getAllByText(name)[0]?.closest("tr") as HTMLElement,
      ).getAllByRole("cell");

    expect(cellsOf("김부모")[payer]).toHaveTextContent("김부모");
    expect(cellsOf("김부모")[student]).toHaveTextContent("김학생");
    expect(cellsOf("박학생")[payer]).toHaveTextContent("박학생");
    expect(cellsOf("박학생")[student]).toHaveTextContent("박학생");
  });

  test("판매가 칸은 감면을 뺀 뒤 낸 금액을 보인다", async () => {
    renderScreen();
    await screen.findByText("김부모");

    const headers = detailTable()
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    const cells = within(
      screen.getByText("김부모").closest("tr") as HTMLElement,
    ).getAllByRole("cell");

    expect(headers.slice(headers.indexOf("정상가(원)"))).toEqual(
      expect.arrayContaining(["정상가(원)", "할인가(원)", "판매가(원)"]),
    );
    expect(cells[headers.indexOf("정상가(원)")]).toHaveProperty(
      "textContent",
      "10,000",
    );
    expect(cells[headers.indexOf("할인가(원)")]).toHaveProperty(
      "textContent",
      "2,000",
    );
    expect(cells[headers.indexOf("판매가(원)")]).toHaveProperty(
      "textContent",
      "8,000",
    );
  });
});

describe("CSV 내려받기(REV-01#18.2)", () => {
  test("UTF-8 BOM 으로 시작하고 관리, 환불처리 같은 조작 칸이 없다", async () => {
    const blobs: Blob[] = [];
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: (blob: Blob) => {
        blobs.push(blob);
        return "blob:test";
      },
      revokeObjectURL: () => {},
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderScreen();
    await screen.findByText("김부모");

    fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("사유 (필수)"), {
      target: { value: "정산 확인" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "확인" }));
    await waitFor(() => expect(blobs).toHaveLength(1));

    const bytes = new Uint8Array(
      await new Promise<ArrayBuffer>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.readAsArrayBuffer(blobs[0] as Blob);
      }),
    );
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes.slice(3));
    const header = text.split("\n")[0] ?? "";
    expect(header).toContain("결제자");
    expect(header).not.toMatch(/관리|환불처리|상세/);
    // 목록에 걸린 줄만 나간다. 지난 달 줄은 없다.
    expect(text).toContain("김부모");
    expect(text).not.toContain("박학생");
    vi.unstubAllGlobals();
  });
});
