// 매출조정과 매출취소 화면(REV-05).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get, post: http.post },
}));

import { formatDate, formatDateTimeDotted } from "@winning/core/time/format.js";
import { Toaster, toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import SalesAdjustAdmin from "@/pages/admin/revenue/SalesAdjustAdmin";
import {
  MenuEditAccessProvider,
  SectionEditAccessProvider,
} from "@/pages/admin/shared/sectionEditAccess";

const TARGET = {
  order_item_id: 11,
  order_id: "ORD-1",
  approve_no: "30123456",
  student_name: "김학생",
  item_name: "[이용권] 학습진단",
  paid_at: "2026-12-11T01:00:00+00:00",
  paid_amount: 90000,
  cancelled: false,
};

const REFUND_DETAIL = {
  id: 7,
  order_id: "ORD-1",
  order_name: "학습진단",
  amount: 90000,
  reason: "중복 결제",
  status: "approved",
  approval_status: "approved",
  reject_reason: null,
  created_at: "2026-12-11T01:00:00Z",
  payer_name: "김학부모",
  student_name: "김학생",
  account_parent_named: false,
  payer_phone: null,
  card_only: false,
  adjusted: null,
  max_refund: 90000,
  provider_balance: null,
  sent_amount: null,
  amount_fixed: false,
  account_rejected: false,
  payer_account: null,
  order: {
    list_amount: 90000,
    discount_amount: 0,
    amount: 90000,
    paid_at: "2026-12-11T01:00:00Z",
  },
};

let adjustments: unknown[] = [];
let cancellations: unknown[] = [];
let targets: unknown[] = [];
let truncated = false;

beforeEach(() => {
  adjustments = [];
  cancellations = [];
  targets = [];
  truncated = false;
  http.get.mockImplementation((path: string) => ({
    json: async () => {
      if (path.includes("refund-requests")) return REFUND_DETAIL;
      if (path.endsWith("/targets")) return { items: targets, truncated };
      if (path.endsWith("/cancellations")) return { items: cancellations };
      return { items: adjustments };
    },
  }));
});

afterEach(() => {
  toast.close();
  vi.clearAllMocks();
});

function renderScreen({
  canEdit = true,
  canRefund = true,
  entry = "/admin/salesAdjust",
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MenuEditAccessProvider
        value={(key) => canRefund && key === "refundRequests"}
      >
        <SectionEditAccessProvider value={canEdit}>
          <MemoryRouter initialEntries={[entry]}>
            <SalesAdjustAdmin />
            <Toaster />
          </MemoryRouter>
        </SectionEditAccessProvider>
      </MenuEditAccessProvider>
    </QueryClientProvider>,
  );
}

describe("매출조정/매출취소 화면", () => {
  test("매입 확정 건은 환불관리로 보내라는 배너를 위에 둔다", () => {
    renderScreen();

    expect(screen.getByRole("note")).toHaveTextContent(
      "이미 결제 매입이 확정된 건은 여기서 취소하지 말고 환불관리(환불처리)로 진행해주세요. 매출조정/매출취소는 매입 확정 전 오류, 중복결제 등 내부 정정 용도입니다.",
    );
  });
});

const targetCalls = () =>
  http.get.mock.calls.filter(([path]) => String(path).endsWith("/targets"));

function search(keyword: string) {
  fireEvent.change(
    screen.getByPlaceholderText("이름 / 주문번호 / 승인번호 입력"),
    { target: { value: keyword } },
  );
  fireEvent.click(screen.getByRole("button", { name: "조회" }));
}

const resultTable = () =>
  screen.findByRole("region", { name: "대상 조회 결과" });

// REV-01#16.1 매출 줄의 매출조정, 매출취소 버튼은 그 주문번호를 q 로 실어 이 화면을 연다.
describe("매출 줄에서 넘어온 조회", () => {
  test("주소의 q 로 칸을 채우고 바로 찾는다", async () => {
    targets = [TARGET];
    renderScreen({ entry: "/admin/salesAdjust?q=ORD-1" });

    expect(
      screen.getByPlaceholderText("이름 / 주문번호 / 승인번호 입력"),
    ).toHaveValue("ORD-1");
    await resultTable();
    expect(targetCalls()).toHaveLength(1);
    expect(targetCalls()[0]?.[1]).toMatchObject({
      searchParams: { q: "ORD-1" },
    });
  });

  test("q 가 없으면 칸이 비고 찾지 않는다", () => {
    renderScreen();

    expect(
      screen.getByPlaceholderText("이름 / 주문번호 / 승인번호 입력"),
    ).toHaveValue("");
    expect(targetCalls()).toHaveLength(0);
  });
});

// #708 (a) 결과가 한도보다 많으면 서버가 앞 20건에서 자르고 truncated 로 알린다.
describe("대상 조회가 잘렸을 때", () => {
  test("조건에 맞는 주문이 더 있다고 알리고 더 자세히 입력하게 한다", async () => {
    targets = [TARGET];
    truncated = true;
    renderScreen();

    search("김");

    await resultTable();
    expect(screen.getByRole("status")).toHaveTextContent(
      "조건에 맞는 주문이 많아 20건까지만 보입니다. 이름이나 주문번호를 더 자세히 입력해주세요.",
    );
  });

  test("잘리지 않았으면 안내하지 않는다", async () => {
    targets = [TARGET];
    renderScreen();

    search("김");

    await resultTable();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("대상 조회", () => {
  test("칸이 비면 안내를 보이고 찾지 않는다", () => {
    renderScreen();

    search("   ");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "이름, 주문번호 또는 승인번호를 입력해주세요.",
    );
    expect(targetCalls()).toEqual([]);
  });

  test("찾은 건마다 대상 정보와 매출조정, 매출취소 버튼을 보인다", async () => {
    targets = [TARGET];
    renderScreen();

    search(" 김학생 ");

    const table = await resultTable();
    expect(targetCalls()[0]).toEqual([
      "admin/sales-adjustments/targets",
      expect.objectContaining({ searchParams: { q: "김학생" } }),
    ]);
    const [head, row] = within(table).getAllByRole("row") as [
      HTMLElement,
      HTMLElement,
    ];
    // REV-01#13 금액 열은 머리글에 "(원)"을 붙이고 칸에는 숫자만 보인다.
    expect(headers(head)).toContain("실납부금액(원)");
    expect(cells(row).slice(0, 6)).toEqual([
      "ORD-1",
      "30123456",
      "김학생",
      "[이용권] 학습진단",
      formatDateTimeDotted(TARGET.paid_at),
      "90,000",
    ]);
    expect(
      within(row).getByRole("button", { name: "매출조정" }),
    ).toBeInTheDocument();
    expect(
      within(row).getByRole("button", { name: "매출취소" }),
    ).toBeInTheDocument();
  });
});

async function pick(name: "매출조정" | "매출취소", row = 0) {
  search("김학생");
  const buttons = within(await resultTable()).getAllByRole("button", { name });
  fireEvent.click(buttons[row] as HTMLElement);
}

const processArea = () =>
  within(screen.getByRole("region", { name: "처리 내용 입력" }));

const textbox = (name: string) => processArea().getByRole("textbox", { name });

describe("대상 조회 실패", () => {
  test.each([
    [
      "서버 사유가 있으면 그 사유를",
      new ApiError({ status: 500, code: "X", detail: "조회 실패 사유" }),
      "조회 실패 사유",
    ],
    [
      "서버 사유가 없으면 기본 문구를",
      new Error("network"),
      "대상을 조회하지 못했어요.",
    ],
  ])("%s 보인다", async (_, cause, message) => {
    http.get.mockImplementation((path: string) => ({
      json: async () => {
        if (path.endsWith("/targets")) throw cause;
        return { items: [] };
      },
    }));
    renderScreen();

    search("김학생");

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });
});

describe("대상 선택", () => {
  test.each(["매출조정", "매출취소"] as const)(
    "이미 취소한 건의 %s 를 누르면 안내하고 처리 칸을 열지 않는다",
    async (name) => {
      targets = [{ ...TARGET, cancelled: true }];
      renderScreen();

      await pick(name);

      expect(screen.getByRole("alert")).toHaveTextContent(
        "이미 취소된 매출 건입니다.",
      );
      expect(screen.queryByRole("textbox", { name: "세부 내용" })).toBeNull();
    },
  );
});

describe("처리 내용 입력", () => {
  const complete = () =>
    fireEvent.click(screen.getByRole("button", { name: "완료" }));

  test("대상을 고르기 전에 완료를 누르면 먼저 조회하라고 안내한다", () => {
    renderScreen();

    complete();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "먼저 대상을 조회 후 선택해주세요.",
    );
    expect(http.post).not.toHaveBeenCalled();
  });
});

function type(name: string, value: string) {
  fireEvent.change(textbox(name), { target: { value } });
}

const submit = () =>
  fireEvent.click(processArea().getByRole("button", { name: "완료" }));

describe("매출조정 입력", () => {
  test("대상 정보와 조정 칸을 보이고 조정 전 금액은 고칠 수 없다", async () => {
    targets = [TARGET];
    renderScreen();

    await pick("매출조정");

    const area = screen.getByRole("region", { name: "처리 내용 입력" });
    for (const text of [
      "주문번호ORD-1",
      "승인번호30123456",
      "수강자명김학생",
      "프로그램[이용권] 학습진단",
      `결제일시${formatDateTimeDotted(TARGET.paid_at)}`,
      "실납부금액90,000원",
    ]) {
      expect(area).toHaveTextContent(text);
    }
    expect(
      within(processArea().getByRole("combobox", { name: "조정 유형" }))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["특수사항", "기타사항", "업무실수"]);
    expect(textbox("조정 전 금액")).toHaveValue("90,000원");
    expect(textbox("조정 전 금액")).toHaveAttribute("readonly");
    expect(textbox("조정 후 금액")).toHaveValue("");
    expect(textbox("처리자")).toHaveValue("");
    expect(textbox("세부 내용")).toHaveAttribute(
      "placeholder",
      "환불 사유가 아닌 특수사항 / 기타사항 / 업무실수 등 구체적인 조정 내용을 입력하세요",
    );
  });

  test.each([
    ["", "금액 정정"],
    ["1,000원", "금액 정정"],
    ["80000", "  "],
  ])(
    "조정 후 금액 %j, 세부 내용 %j 이면 안내하고 보내지 않는다",
    async (after, detail) => {
      targets = [TARGET];
      renderScreen();
      await pick("매출조정");

      type("조정 후 금액", after);
      type("세부 내용", detail);
      submit();

      expect(processArea().getByRole("alert")).toHaveTextContent(
        "조정 후 금액과 세부 내용을 입력해주세요.",
      );
      expect(http.post).not.toHaveBeenCalled();
    },
  );
});

describe("매출조정 등록", () => {
  async function fillAdjust() {
    targets = [TARGET];
    renderScreen();
    await pick("매출조정");
    fireEvent.change(
      processArea().getByRole("combobox", { name: "조정 유형" }),
      { target: { value: "업무실수" } },
    );
    type("조정 후 금액", "80,000");
    type("처리자", "박담당");
    type("세부 내용", " 금액 정정 ");
  }

  test("고친 내용을 멱등 키와 함께 보내고 반영 안내 뒤 칸을 비운다", async () => {
    http.post.mockReturnValue({ json: async () => ({}) });
    await fillAdjust();

    submit();

    expect(
      await screen.findByText(
        "매출 조정이 등록되어 매출 내역과 조정 등록 명단에 반영되었습니다.",
      ),
    ).toBeInTheDocument();
    // 명단을 다시 읽어야 방금 건이 올라온다(REV-05#4.1).
    await waitFor(() =>
      expect(getCalls("admin/sales-adjustments")).toHaveLength(2),
    );
    expect(http.post).toHaveBeenCalledExactlyOnceWith(
      "admin/sales-adjustments",
      {
        json: {
          orderItemId: 11,
          type: "업무실수",
          beforeAmount: 90000,
          afterAmount: 80000,
          detail: "금액 정정",
          processorName: "박담당",
        },
        headers: { "Idempotency-Key": expect.any(String) },
      },
    );
    expect(
      processArea().queryByRole("textbox", { name: "세부 내용" }),
    ).toBeNull();
  });

  test("서버가 거절하면 그 사유를 보이고 적은 내용을 둔다", async () => {
    http.post.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 409,
          code: "x",
          detail: "그 사이 결제 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
        });
      },
    });
    await fillAdjust();

    submit();

    expect(await processArea().findByRole("alert")).toHaveTextContent(
      "그 사이 결제 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
    );
    expect(textbox("조정 후 금액")).toHaveValue("80,000");
  });
});

describe("처리 칸 취소", () => {
  test("취소를 누르면 적은 내용을 버리고 칸을 닫는다", async () => {
    targets = [TARGET];
    renderScreen();
    await pick("매출조정");
    type("세부 내용", "금액 정정");

    fireEvent.click(processArea().getByRole("button", { name: "취소" }));

    expect(
      processArea().queryByRole("textbox", { name: "세부 내용" }),
    ).toBeNull();
    await pick("매출조정");
    expect(textbox("세부 내용")).toHaveValue("");
    expect(http.post).not.toHaveBeenCalled();
  });
});

const LINES = [
  TARGET,
  {
    ...TARGET,
    order_item_id: 12,
    item_name: "[이용권] 성장설계",
    paid_amount: 18000,
  },
];

describe("매출취소 입력", () => {
  test("주문 전체의 대상 정보와 취소 칸을 보이고 취소 금액은 고칠 수 없다", async () => {
    targets = LINES;
    renderScreen();

    await pick("매출취소", 1);

    const area = screen.getByRole("region", { name: "처리 내용 입력" });
    for (const text of [
      "주문번호ORD-1",
      "승인번호30123456",
      "수강자명김학생",
      "프로그램[이용권] 학습진단, [이용권] 성장설계",
      `결제일시${formatDateTimeDotted(TARGET.paid_at)}`,
      "실납부금액108,000원",
    ]) {
      expect(area).toHaveTextContent(text);
    }
    expect(textbox("취소 금액")).toHaveValue("108,000원");
    expect(textbox("취소 금액")).toHaveAttribute("readonly");
    expect(
      within(processArea().getByRole("combobox", { name: "취소 유형" }))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["특수사항", "기타사항", "업무실수"]);
    expect(textbox("처리자")).toHaveValue("");
    expect(textbox("세부 내용")).toHaveValue("");
    const refund = processArea().getByRole("checkbox", {
      name: "고객에게 환불이 필요한가요?",
    });
    expect(refund).not.toBeChecked();
    expect(refund).toHaveAccessibleDescription(
      "체크하면 완료 후 자동으로 환불처리 화면으로 이동해 이어서 처리할 수 있습니다.",
    );
  });
});

describe("매출취소 등록", () => {
  async function fillCancel() {
    targets = LINES;
    renderScreen();
    await pick("매출취소");
  }

  test("세부 내용이 비면 안내하고 보내지 않는다", async () => {
    await fillCancel();

    submit();

    expect(processArea().getByRole("alert")).toHaveTextContent(
      "세부 내용을 입력해주세요.",
    );
    expect(http.post).not.toHaveBeenCalled();
  });

  test("환불이 필요 없으면 주문을 취소하고 명단 반영과 결제사 안내를 띄운다", async () => {
    http.post.mockReturnValue({
      json: async () => ({ refund_request_id: null }),
    });
    await fillCancel();
    fireEvent.change(
      processArea().getByRole("combobox", { name: "취소 유형" }),
      { target: { value: "기타사항" } },
    );
    type("처리자", "박담당");
    type("세부 내용", " 중복 결제 ");

    submit();

    expect(
      await screen.findByText(
        "매출 취소가 등록되어 매출 내역과 매출 취소 명단에 반영되었습니다.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        '결제사에는 취소를 보내지 않습니다. 고객에게 돈을 돌려주려면 매출 상세의 "수동처리"로 진행해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(http.post).toHaveBeenCalledExactlyOnceWith(
      "admin/sales-adjustments/cancellations",
      {
        json: {
          orderId: "ORD-1",
          type: "기타사항",
          detail: "중복 결제",
          processorName: "박담당",
          refundNeeded: false,
        },
        headers: { "Idempotency-Key": expect.any(String) },
      },
    );
    expect(
      processArea().queryByRole("textbox", { name: "세부 내용" }),
    ).toBeNull();
    await waitFor(() =>
      expect(getCalls("admin/sales-adjustments/cancellations")).toHaveLength(2),
    );
  });

  test("서버 사유 없이 실패하면 매출 취소를 처리하지 못했다고 알린다", async () => {
    http.post.mockReturnValue({
      json: async () => {
        throw new Error("network");
      },
    });
    await fillCancel();
    type("세부 내용", "중복 결제");

    submit();

    expect(await processArea().findByRole("alert")).toHaveTextContent(
      "매출 취소를 처리하지 못했어요.",
    );
  });

  test("취소를 누르면 적은 내용을 버리고 칸을 닫는다", async () => {
    await fillCancel();
    type("세부 내용", "중복 결제");

    fireEvent.click(processArea().getByRole("button", { name: "취소" }));

    expect(
      processArea().queryByRole("textbox", { name: "세부 내용" }),
    ).toBeNull();
    expect(http.post).not.toHaveBeenCalled();
  });
});

describe("환불이 필요한 매출취소", () => {
  const MOVE_MESSAGE =
    "매출 취소가 등록되었습니다. 고객 환불이 필요해 환불처리 화면으로 이동합니다.";

  async function cancelWithRefund(canRefund: boolean) {
    targets = [TARGET];
    http.post.mockReturnValue({
      json: async () => ({ refund_request_id: 7 }),
    });
    renderScreen({ canRefund });
    await pick("매출취소");
    type("세부 내용", "중복 결제");
    fireEvent.click(
      processArea().getByRole("checkbox", {
        name: "고객에게 환불이 필요한가요?",
      }),
    );
    submit();
  }

  const refundDetailCalls = () =>
    http.get.mock.calls.filter(([path]) =>
      String(path).endsWith("refund-requests/7"),
    );

  test("안내 뒤 만든 환불 신청의 환불 금액 계산 창을 바로 연다", async () => {
    await cancelWithRefund(true);

    expect(await screen.findByText(MOVE_MESSAGE)).toBeInTheDocument();
    expect(
      await screen.findByRole("dialog", { name: "환불 금액 계산" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(refundDetailCalls()).not.toEqual([]));
    expect(http.post.mock.calls[0]?.[1]).toMatchObject({
      json: { refundNeeded: true },
    });
  });

  // #708 (c) 환불 신청 수정 권한이 없는 관리자도 환불 신청이 만들어졌고 어디서 처리하는지 알아야 한다. 기획 문서(REV-05#5, #6)는 화면 이동이 아니라 제자리 창이라 흐름은 그대로 둔다.
  test("환불 신청 수정 권한이 없으면 창을 열지 않고 환불 신청이 만들어졌음과 처리할 곳을 알린다", async () => {
    await cancelWithRefund(false);

    expect(
      await screen.findByText(
        "매출 취소가 등록되었습니다. 고객 환불이 필요해 환불 신청이 만들어졌습니다. 환불 신청 수정 권한이 있는 관리자가 환불 신청 내역에서 처리합니다.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(MOVE_MESSAGE)).toBeNull();
    expect(screen.queryByRole("dialog", { name: "환불 금액 계산" })).toBeNull();
    expect(screen.queryByText(/수동처리/)).toBeNull();
  });
});

const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

async function listRows(name: string, rows: number) {
  const region = screen.getByRole("region", { name });
  await waitFor(() =>
    expect(within(region).getAllByRole("row")).toHaveLength(rows + 1),
  );
  return within(region).getAllByRole("row");
}

const getCalls = (path: string) =>
  http.get.mock.calls.filter(([called]) => called === path);

const headers = (row: HTMLElement) =>
  within(row)
    .getAllByRole("columnheader")
    .map((cell) => cell.textContent);

const ADJUSTMENT = {
  id: 1,
  order_id: "ORD-1",
  student_name: "김학생",
  adjust_type: "업무실수",
  before_paid: 90000,
  after_paid: 100000,
  detail: "금액 정정",
  processor_name: "박담당",
  created_at: "2026-12-11T02:00:00+00:00",
};

describe("조정 등록 명단", () => {
  test("조정 건을 칸마다 보이고 차액은 늘면 초록, 줄면 빨강이다", async () => {
    adjustments = [
      ADJUSTMENT,
      { ...ADJUSTMENT, id: 2, after_paid: 80000, student_name: null },
    ];
    renderScreen();

    expect(
      screen.getByRole("heading", { name: "조정 등록 명단" }),
    ).toBeInTheDocument();
    const [head, up, down] = (await listRows("조정 등록 명단", 2)) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(headers(head)).toEqual([
      "번호",
      "조정일",
      "주문번호",
      "수강자명",
      "조정유형",
      "조정 전(원)",
      "조정 후(원)",
      "차액(원)",
      "세부 내용",
      "처리자",
      "상태",
    ]);
    expect(cells(up)).toEqual([
      "1",
      formatDate(ADJUSTMENT.created_at),
      "ORD-1",
      "김학생",
      "업무실수",
      "90,000",
      "100,000",
      "+10,000",
      "금액 정정",
      "박담당",
      "반영완료",
    ]);
    expect(within(up).getByText("+10,000")).toHaveClass("text-green-600");
    expect(cells(down)[3]).toBe("-");
    expect(within(down).getByText("-10,000")).toHaveClass("text-destructive");
  });
});

describe("매출 취소 명단", () => {
  test("서버 사유 없이 읽기에 실패하면 명단마다 제 이름으로 알린다", async () => {
    http.get.mockImplementation(() => ({
      json: async () => {
        throw new Error("network");
      },
    }));
    renderScreen();

    const alertOf = (name: string) =>
      within(screen.getByRole("region", { name })).findByRole("alert");

    expect(await alertOf("매출 취소 명단")).toHaveTextContent(
      "매출 취소 명단을 불러오지 못했어요.",
    );
    expect(await alertOf("조정 등록 명단")).toHaveTextContent(
      "매출 조정 명단을 불러오지 못했어요.",
    );
  });

  test("취소 건을 칸마다 보인다", async () => {
    cancellations = [
      {
        order_id: "ORD-1",
        approve_no: "30123456",
        student_name: "김학생",
        cancel_type: "기타사항",
        amount: 108000,
        detail: "중복 결제",
        processor_name: "관리자",
        created_at: "2026-12-11T02:00:00+00:00",
      },
    ];
    renderScreen();

    expect(
      screen.getByRole("heading", { name: "매출 취소 명단" }),
    ).toBeInTheDocument();
    const [head, row] = (await listRows("매출 취소 명단", 1)) as [
      HTMLElement,
      HTMLElement,
    ];
    expect(headers(head)).toEqual([
      "번호",
      "취소일",
      "주문번호",
      "승인번호",
      "수강자명",
      "유형",
      "취소금액(원)",
      "세부 내용",
      "처리자",
      "상태",
    ]);
    expect(cells(row)).toEqual([
      "1",
      formatDate("2026-12-11T02:00:00+00:00"),
      "ORD-1",
      "30123456",
      "김학생",
      "기타사항",
      "108,000",
      "중복 결제",
      "관리자",
      "취소완료",
    ]);
  });
});

describe("보기 전용 관리자", () => {
  // #708 (b) 대상을 고르기 전의 완료도 수정 권한이 있어야 누를 수 있다.
  test("대상을 고르기 전에도 완료를 누를 수 없다", () => {
    renderScreen({ canEdit: false });

    const button = screen.getByRole("button", { name: "완료" });

    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test.each(["매출조정", "매출취소"] as const)(
    "%s 칸의 완료를 누를 수 없다",
    async (name) => {
      targets = [TARGET];
      renderScreen({ canEdit: false });

      await pick(name);

      expect(
        processArea().getByRole("button", { name: "완료" }),
      ).toBeDisabled();
      expect(processArea().getByRole("button", { name: "취소" })).toBeEnabled();
    },
  );
});

// "전체 N건" 줄. 숫자가 따로 감싸져 있어 문단 전체 글자로 찾는다.
const countLines = (root: ParentNode = document.body) =>
  Array.from(root.querySelectorAll("p"))
    .map((p) => p.textContent ?? "")
    .filter((text) => /^전체 .*건$/.test(text));

describe("명단의 전체 건수", () => {
  const listSection = (title: string) =>
    screen
      .getByRole("heading", { name: title })
      .closest("section") as HTMLElement;
  const TITLES = ["조정 등록 명단", "매출 취소 명단"];

  test("명단마다 표 위에 자기 줄 수를 보인다", async () => {
    const row = (id: number) => ({
      order_id: `ORD-${id}`,
      created_at: "2026-12-11T01:00:00Z",
      student_name: "김학생",
      detail: "",
      processor_name: "관리자",
    });
    adjustments = [1, 2].map((id) => ({
      ...row(id),
      adjust_type: "금액 조정",
      before_paid: 1000,
      after_paid: 900,
    }));
    renderScreen();

    await vi.waitFor(() =>
      expect(countLines(listSection("조정 등록 명단"))).toEqual(["전체 2건"]),
    );
    await vi.waitFor(() =>
      expect(countLines(listSection("매출 취소 명단"))).toEqual(["전체 0건"]),
    );
  });

  test("불러오는 중에는 건수를 보이지 않는다", () => {
    http.get.mockReturnValue({ json: () => new Promise(() => {}) });
    renderScreen();

    for (const title of TITLES) {
      expect(countLines(listSection(title))).toEqual([]);
    }
  });
});
