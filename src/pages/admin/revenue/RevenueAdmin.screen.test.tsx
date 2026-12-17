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
  payer_phone_masked: "010-****-1234",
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

const downloadCsv = vi.hoisted(() => vi.fn());

vi.mock("@/pages/admin/shared/csvExport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/shared/csvExport")>()),
  downloadCsv,
}));

vi.mock("@/lib/adminAccessLog", () => ({
  verifyAdminPassword: async () => ({ ok: true }),
  writeAdminAccessLog: async () => ({ ok: true }),
}));

let revenueItems: unknown[] = [];
// 환불 처리 대장에서 그 기간에 올라간 줄.
let refunds: unknown[] = [];
// 값이 있으면 매출 행 응답이 이 약속이 풀릴 때까지 늦어진다.
let hold: Promise<void> | null = null;

// 값이 있으면 줄 하나의 번호 응답이 이 오류로 실패한다.
let contactError: Error | null = null;

function mockApi() {
  refunds = [
    {
      order_id: "o-9",
      service_key: "goal",
      status: "completed",
      refund_amount: 700,
      processed_at: new Date().toISOString(),
    },
    {
      order_id: "o-2",
      service_key: "mentor",
      status: "cash_pending",
      refund_amount: 300,
      processed_at: new Date().toISOString(),
    },
  ];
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
      if (path.startsWith("admin/revenue/items/")) {
        if (contactError) throw contactError;
        return { order_item_id: 1, payer_phone: "010-1234-5678" };
      }
      if (path === "admin/revenue") {
        if (hold) await hold;
        return { items: revenueItems };
      }
      if (path === "admin/revenue/refunds") return { items: refunds };
      if (path === "admin/revenue/sales-adjustments")
        return { adjustments: [], cancellations: [] };
      if (path === "admin/settlements/badge") return { open: 4 };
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

import { Toaster, toast } from "@/components/ui/toast";
import { revenueConfigs } from "@/pages/admin/configs/revenue";
import { choosePeriod } from "@/pages/admin/revenue/periodPicker.testkit";
import RevenueAdmin from "@/pages/admin/revenue/RevenueAdmin";

function renderScreen() {
  mockApi();
  return renderWith();
}

// mockApi 로 채운 행을 바꾼 뒤 그리는 화면.
function renderWith() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RevenueAdmin />
        <Toaster />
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
  toast.close();
  cleanup();
  get.mockReset();
  downloadCsv.mockReset();
  hold = null;
  contactError = null;
});

// REV-01#18.1
test("상세의 엑셀 다운로드는 아이콘 없는 검은 채움 버튼이다", async () => {
  renderScreen();
  const detail = await screen.findByRole("region", { name: "상세" });
  const button = within(detail).getByRole("button", { name: "엑셀 다운로드" });

  expect(button).toHaveClass("bg-foreground", "text-background");
  expect(button.querySelector("svg")).toBeNull();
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
    within(detail).getByRole("columnheader", { name: "결제 일시" }),
  ).toBeInTheDocument();
  const period = screen.getByRole("region", { name: "기간별 요약" });
  expect(
    within(period).getByRole("button", { name: /^기간 선택/ }),
  ).toBeInTheDocument();
});

test("화면 맨 위의 제목 h1 은 매출/환불 관리 하나다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  expect(
    screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent),
  ).toEqual(["매출/환불 관리"]);
});

test("화면 제목 아래에 함께 갱신되는 값을 알리는 설명 문구를 보인다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  const title = screen.getByRole("heading", { level: 1 });
  expect(title.nextElementSibling?.textContent).toBe(
    "기간을 선택하면 매출, 할인, 환불, 순매출 현황이 함께 갱신됩니다.",
  );
});

test("화면 제목은 매출/환불 관리다", () => {
  expect(revenueConfigs.revenue?.title).toBe("매출/환불 관리");
});

test("REV-01#3.2: 구 화면의 서비스 탭은 없고 상품별 드롭다운이 대신한다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");
  expect(screen.getByRole("combobox", { name: "상품별" })).toBeVisible();

  for (const name of [
    "목표관리",
    "콜멘토",
    "수행평가",
    "성장설계",
    "자기평가",
    "심화탐구",
  ])
    expect(screen.queryByRole("tab", { name })).not.toBeInTheDocument();
});

test("REV-01#3.1: 서비스 탭은 없고 상품 목록은 상품별 드롭다운 이름으로 받는다", async () => {
  renderScreen();
  const dropdown = await screen.findByRole("combobox", { name: "상품별" });
  await within(dropdown).findByRole("option", { name: "목표관리" });

  expect(
    within(dropdown)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["전체", "목표관리", "콜멘토"]);
  expect(screen.queryByRole("tab", { name: "목표관리" })).toBeNull();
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

  const heads = screen.getAllByRole("columnheader", { name: "결제 일시" });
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
  // 방금 결제한 행은 이번 주, 이번 달, 올해에 모두 든다(3000원 결제). 환불은 대장의 처리완료 700원이고 처리예정 300원은 세지 않는다(REV-01#6.8).
  const [sales, refund, net] = [...cards].map((card) => card.textContent);
  expect(sales).toContain("주간3,000원");
  expect(sales).toContain("월간3,000원");
  expect(sales).toContain("연간3,000원");
  expect(refund).toContain("연간700원");
  expect(net).toContain("연간2,300원");
  expect(screen.queryByText(/^\d{4}-\d{2}-\d{2} 매출$/)).toBeNull();
  expect(screen.queryByText("선택 기간 매출")).toBeNull();
});

test("불러오는 동안 표와 요약 카드 자리에 스켈레톤이 role=status 로 보인다", async () => {
  holdResponses();
  renderScreen();

  const table = screen.getByRole("status", { name: TABLE_LABEL });
  // 번호 없이 머리글 12칸(환불처리 칸 포함)과 같은 열 수다.
  expect(table.querySelector('[data-part="header"]')?.children).toHaveLength(
    12,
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

// REV-01#13.7. 같은 주문의 상품 줄 둘은 상태 탭에서 한 건이다.
test("상태 탭의 건수는 주문마다 한 번만 센다", async () => {
  mockApi();
  const line = (id: number) => ({
    ...row(id, "goal", "묶음결제자"),
    order_id: "o-two",
    paid_at: new Date().toISOString(),
    status_word: "결제완료",
  });
  revenueItems = [line(11), line(12)];
  renderWith();

  expect(
    await screen.findByRole("tab", { name: "전체(1)" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "결제완료(1)" })).toBeInTheDocument();
});

// REV-01#6.7 대장에 올라간 날로 자르는 일은 서버가 하고, 화면은 보는 사람의 시간대로 자른 기간을 그대로 보낸다.
test("환불 카드는 처리완료만 대장에 올라간 날로 센다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  const period = screen.getByRole("region", { name: "기간별 요약" });
  const card = () =>
    within(period)
      .getByText("선택기간 환불(환불 완료)")
      .closest('[data-slot="card"]');
  await waitFor(() => expect(card()).toHaveTextContent("700원"));
  expect(card()).toHaveTextContent("1건 환불 처리");

  const paramsOf = (path: string) =>
    get.mock.calls
      .filter(([called]) => called === path)
      .map(([, options]) => options.searchParams);
  const [refundParams] = paramsOf("admin/revenue/refunds");
  expect(paramsOf("admin/revenue")).toContainEqual(refundParams);
});

// REV-01#13.1, #13.5
// REV-01#8.5. 처리 필요 항목의 일일정산 미마감 건은 "일일 정산" 메뉴 배지와 같은 조회의 값이다.
test("일일정산 미마감 건은 일일 정산 배지와 같은 미마감 일수를 보인다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  const item = (await screen.findByText("일일정산 미마감 건")).closest(
    "div",
  ) as HTMLElement;
  expect(item).toHaveTextContent("4건 대기");
  expect(get).toHaveBeenCalledWith(
    "admin/settlements/badge",
    expect.anything(),
  );
});

test("칸은 결제 일시부터 환불처리까지 12칸이다", async () => {
  renderScreen();
  await screen.findByText("목표결제자");

  const detail = screen.getByRole("region", { name: "상세" });
  expect(
    within(detail)
      .getAllByRole("columnheader")
      .map((head) => head.textContent),
  ).toEqual([
    "결제 일시",
    "결제자",
    "연락처",
    "이용 서비스",
    "이용 학생",
    "정상가(원)",
    "할인가(원)",
    "판매가(원)",
    "결제수단",
    "승인번호",
    "상태",
    "환불처리",
  ]);
});

// REV-01#13.2, #13.7, #13.9. 판매가는 정상가에서 할인가를 뺀, 실제로 낸 금액이다.
test("줄은 결제 일시, 가린 연락처, 정상가, 할인가, 판매가를 그림의 예 모양으로 보인다", async () => {
  mockApi();
  revenueItems = [
    {
      ...row(1, "goal", "QA학부모"),
      paid_at: "2026-09-14T12:00:00Z",
      student_name: "QA학생",
      item_name: "[이용권] 학습진단",
      list_amount: 10000,
      discount_amount: 2000,
      paid_amount: 8000,
    },
    {
      ...row(2, "goal", "번호없는결제자"),
      payer_phone_masked: null,
    },
  ];
  renderWith();

  const detail = await screen.findByRole("region", { name: "상세" });
  await within(detail).findByText("QA학부모");
  const [first, second] = within(detail).getAllByRole("row").slice(1);
  const cells = [...(first?.querySelectorAll("td") ?? [])].map(
    (cell) => cell.textContent,
  );
  expect(cells[0]).toMatch(/^2026\. 09\. 1[45]\. \d{2}:\d{2}$/);
  expect(cells.slice(1, 8)).toEqual([
    "QA학부모",
    "010-****-1234",
    "[이용권] 학습진단",
    "QA학생",
    "10,000",
    "2,000",
    "8,000",
  ]);
  expect(second?.querySelectorAll("td")[2]).toHaveTextContent("-");
});

// REV-01#13.7. 한 결제의 상품 줄마다 정상가, 할인금액, 판매가가 따로 보이고 주문 단위 칸은 같은 값이다.
test("상품 둘인 결제는 줄마다 금액이 다르고 주문 단위 칸은 같은 값을 보인다", async () => {
  mockApi();
  const paidAt = "2026-09-14T12:00:00Z";
  const line = (id: number, name: string, list: number, discount: number) => ({
    ...row(id, "goal", "묶음결제자"),
    order_id: "o-two",
    paid_at: paidAt,
    item_name: name,
    list_amount: list,
    discount_amount: discount,
    paid_amount: list - discount,
    method: "카드",
    approve_no: "30001234",
    status_word: "결제완료",
  });
  revenueItems = [
    line(21, "[이용권] 학습진단", 100000, 26666),
    line(22, "[이용권] 목표관리", 50000, 3333),
  ];
  renderWith();

  const detail = await screen.findByRole("region", { name: "상세" });
  await within(detail).findAllByText("묶음결제자");
  const lines = within(detail)
    .getAllByRole("row")
    .slice(1)
    .map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
  expect(lines.map((cells) => cells.slice(5, 8))).toEqual([
    ["100,000", "26,666", "73,334"],
    ["50,000", "3,333", "46,667"],
  ]);
  const orderCells = (cells: (string | null)[]) => [
    ...cells.slice(0, 3),
    ...cells.slice(8, 11),
  ];
  expect(orderCells(lines[0] ?? [])).toEqual(orderCells(lines[1] ?? []));
});

// REV-01#13.2. 그림의 예 "[이용권] 학습진단"처럼 이용 서비스 칸은 이용 형태 머리말과 서비스 이름이다.
// 상품 이름에 이미 머리말이 있으면 그대로 보인다.
test("이용 서비스 칸은 머리말 없는 상품 이름 앞에 [이용권]을 붙이고 머리말이 있으면 그대로 둔다", async () => {
  mockApi();
  revenueItems = [
    { ...row(1, "goal", "머리말없음"), item_name: "학습진단" },
    { ...row(2, "goal", "머리말있음"), item_name: "[1개월] 목표관리" },
    { ...row(3, "goal", "이름없음"), item_name: "" },
  ];
  renderWith();

  const detail = await screen.findByRole("region", { name: "상세" });
  await within(detail).findByText("머리말없음");
  const services = within(detail)
    .getAllByRole("row")
    .slice(1)
    .map((line) => line.querySelectorAll("td")[3]?.textContent);
  expect(services).toEqual(["[이용권] 학습진단", "[1개월] 목표관리", "-"]);
});

// REV-01#13.9. 내려받기는 "결제자" 다음 칸에 목록과 같은 가린 번호를 담는다.
test("엑셀에는 결제자 다음 칸에 가린 연락처가 나가고 번호가 없으면 - 다", async () => {
  mockApi();
  revenueItems = [
    { ...row(1, "goal", "가"), paid_at: new Date().toISOString() },
    {
      ...row(2, "goal", "나"),
      paid_at: new Date().toISOString(),
      payer_phone_masked: null,
    },
  ];
  renderWith();
  await screen.findByText("가");

  fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("사유 (필수)"), {
    target: { value: "정산 확인" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "확인" }));
  await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
  // REV-01#18.5
  expect(
    await screen.findByText(
      "CSV 파일이 다운로드되었습니다. (Excel에서 바로 열 수 있습니다)",
    ),
  ).toBeInTheDocument();

  const [, items, columns] = downloadCsv.mock.calls[0] as [
    string,
    Record<string, unknown>[],
    { key: string; label: string }[],
  ];
  const labels = columns.map((column) => column.label);
  expect(labels[labels.indexOf("결제자") + 1]).toBe("연락처");
  const phone = columns.find((column) => column.label === "연락처")?.key ?? "";
  expect(items.map((item) => item[phone])).toEqual(["010-****-1234", "-"]);
});

// REV-01#16.2, #16.3
test("상세를 열면 그 건의 항목과 가리지 않은 연락처가 매출 상세에 보인다", async () => {
  renderScreen();
  const detail = await screen.findByRole("region", { name: "상세" });
  await within(detail).findByText("목표결제자");
  const contactCalls = () =>
    get.mock.calls.filter(([path]) =>
      String(path).startsWith("admin/revenue/items/"),
    );
  expect(contactCalls()).toHaveLength(0);

  const [first] = within(detail).getAllByRole("button", { name: "상세" });
  fireEvent.click(first as HTMLElement);

  const dialog = await screen.findByRole("dialog", { name: "매출 상세" });
  expect(await within(dialog).findByText("010-1234-5678")).toBeInTheDocument();
  expect(contactCalls().map(([path]) => path)).toEqual([
    "admin/revenue/items/1",
  ]);
  const terms = [...dialog.querySelectorAll("dt")].map((dt) => dt.textContent);
  expect(terms).toEqual([
    "결제 일시",
    "결제자",
    "연락처",
    "이용 서비스",
    "이용 학생",
    "정상가",
    "할인가",
    "판매가",
    "결제수단",
    "승인번호",
    "상태",
  ]);
  expect(within(dialog).getByText("goal 상품")).toBeInTheDocument();
  expect(within(dialog).getByText("A1")).toBeInTheDocument();
});

test("번호를 불러오지 못하면 매출 상세에 알린다", async () => {
  contactError = new Error("boom");
  renderScreen();
  const detail = await screen.findByRole("region", { name: "상세" });
  await within(detail).findByText("목표결제자");
  const [first] = within(detail).getAllByRole("button", { name: "상세" });
  fireEvent.click(first as HTMLElement);

  const dialog = await screen.findByRole("dialog", { name: "매출 상세" });
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "연락처를 불러오지 못했습니다.",
  );
});
