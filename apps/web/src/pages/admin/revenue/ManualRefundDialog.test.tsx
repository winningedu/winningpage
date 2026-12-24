// 수동처리 환불 창(REV-01-2 수동 모드: #2 취소 상품, #4 환불 정보, #5 환불 금액 조정, #7 환불 방법, #9 요청일과 승인).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get, post: http.post },
}));

import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { Toaster, toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import ManualRefundDialog from "@/pages/admin/revenue/ManualRefundDialog";

const CONTEXT = {
  available: true,
  max_refund: 8000,
  order_status: "paid",
  paid_at: "2026-12-01T01:00:00Z",
  list_amount: 10000,
  discount_amount: 2000,
  amount: 8000,
  payer_name: "QA학부모",
  student_name: "QA학생",
  payer_time_zone: "Asia/Seoul",
  time_zone_missing: false,
  today_in_payer_zone: "2026-12-08",
  paid_date_in_payer_zone: "2026-12-01",
  is_virtual_account: false,
  student_paid: false,
  refund_account_hint: null,
  has_live_pass: true,
  cash_allowed: true,
  items: [
    {
      order_item_id: 11,
      name: "[이용권] 학습진단",
      live: true,
      revoked: false,
      components: [],
    },
    {
      order_item_id: 12,
      name: "[이용권] 성장설계",
      live: true,
      revoked: false,
      components: [],
    },
    {
      order_item_id: 13,
      name: "[이용권] 이미 거둠",
      live: false,
      revoked: true,
      components: [],
    },
  ],
};

const QUOTE = {
  calculated: 6000,
  final: 6000,
  clamped_reason: null,
  max_refund: 8000,
};

let context: Record<string, unknown> = CONTEXT;
let quote: Record<string, unknown> = QUOTE;

beforeEach(() => {
  context = CONTEXT;
  quote = QUOTE;
  http.get.mockImplementation((path: string) => ({
    json: async () => (path.endsWith("/context") ? context : quote),
  }));
  http.post.mockImplementation(() => ({
    json: async () => ({
      id: 5,
      source: "manual",
      status: "completed",
      amount: 6000,
    }),
  }));
});

afterEach(() => {
  toast.close();
  http.get.mockReset();
  http.post.mockReset();
});

function renderDialog() {
  const onClose = vi.fn();
  const onChanged = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ManualRefundDialog
        orderId="ORD-1"
        onClose={onClose}
        onChanged={onChanged}
      />
      <Toaster />
    </QueryClientProvider>,
  );
  return { onClose, onChanged };
}

const toastTitle = () =>
  waitFor(() => {
    const title = document.querySelector('[data-slot="toast-title"]');
    if (!title) throw new Error("토스트가 아직 없다");
    return title;
  });

const approveButton = (label: RegExp = /원 환불 수동처리$/) =>
  screen.findByRole("button", { name: label });

async function chooseItem(name: string) {
  fireEvent.click(await screen.findByRole("checkbox", { name }));
}

async function writeReason(text = "고객 전화 요청") {
  fireEvent.change(await screen.findByLabelText("환불 사유"), {
    target: { value: text },
  });
}

describe("수동처리 창 취소 상품과 승인", () => {
  test("주문 항목마다 체크 칸이 있고 머리의 숫자는 고른 항목 수이며 이미 거둔 항목도 고를 수 있다", async () => {
    renderDialog();

    const heading = await screen.findByRole("heading", { name: /취소 상품/ });
    expect(heading).toHaveTextContent("취소 상품 0");
    await chooseItem("[이용권] 학습진단");
    await chooseItem("[이용권] 이미 거둠");

    expect(heading).toHaveTextContent("취소 상품 2");
  });

  test("이용권이 남은 주문은 항목을 고르기 전까지 승인 버튼이 막히고, 고르면 견적 금액이 버튼에 뜬다", async () => {
    renderDialog();
    await writeReason();

    expect(await approveButton(/수동처리$/)).toBeDisabled();

    await chooseItem("[이용권] 학습진단");

    const button = await approveButton();
    await waitFor(() =>
      expect(button).toHaveTextContent("6,000원 환불 수동처리"),
    );
    expect(button).toBeEnabled();
    expect(http.get).toHaveBeenCalledWith(
      "admin/manual-refunds/quote",
      expect.objectContaining({
        searchParams: {
          orderId: "ORD-1",
          orderItemIds: "11",
          requestDate: "2026-12-08",
        },
      }),
    );
  });

  test("환불 사유를 비우고 누르면 처리하지 않고 안내한다", async () => {
    renderDialog();
    await chooseItem("[이용권] 학습진단");
    await waitFor(async () =>
      expect(await approveButton()).toHaveTextContent("6,000원"),
    );

    fireEvent.click(await approveButton());

    expect(await screen.findByText("환불 사유를 입력해주세요.")).toBeVisible();
    expect(http.post).not.toHaveBeenCalled();
  });

  test("카드 환불 승인은 창 키와 고른 항목, 요청일을 보내고 완료 문구를 띄운 뒤 닫는다", async () => {
    const { onChanged, onClose } = renderDialog();
    await chooseItem("[이용권] 학습진단");
    await writeReason();
    await waitFor(async () =>
      expect(await approveButton()).toHaveTextContent("6,000원"),
    );

    fireEvent.click(await approveButton());

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/manual-refunds",
      expect.objectContaining({
        json: {
          windowKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
          orderId: "ORD-1",
          orderItemIds: [11],
          kind: "general",
          method: "card",
          amount: 6000,
          adjusted: false,
          reason: "고객 전화 요청",
          requestDate: "2026-12-08",
        },
      }),
    );
    expect(await toastTitle()).toHaveTextContent(
      "토스페이먼츠 API로 환불 요청이 전송되어 처리가 완료되었습니다.",
    );
    expect(onClose).toHaveBeenCalled();
  });

  test("뒤로가기는 처리하지 않고 닫는다", async () => {
    const { onClose } = renderDialog();

    fireEvent.click(await screen.findByRole("button", { name: "뒤로가기" }));

    expect(onClose).toHaveBeenCalled();
    expect(http.post).not.toHaveBeenCalled();
  });
});

describe("수동처리 창 취소 상품 줄", () => {
  test("상품마다 사용 횟수와 유효기간을 보인다(REV-01-2#2)", async () => {
    const usage = { used: 3, total: 20, months: 1, days: null };
    http.get.mockImplementation((path: string) => ({
      json: async () =>
        path.endsWith("/context")
          ? {
              ...CONTEXT,
              items: [{ ...CONTEXT.items[0], pass_usage: usage }],
            }
          : QUOTE,
    }));
    renderDialog();

    const box = await screen.findByRole("checkbox", {
      name: "[이용권] 학습진단",
    });
    expect(box.closest("li")).toHaveTextContent("사용 횟수3회/20회");
    expect(box.closest("li")).toHaveTextContent("유효기간1개월");
  });

  test("상품명 줄 이름과 결제일시를 보인다", async () => {
    renderDialog();

    expect(await screen.findByText("상품명")).toBeVisible();
    expect(screen.getByText("결제일시").parentElement).toHaveTextContent(
      formatDateTimeDotted(CONTEXT.paid_at),
    );
  });
});

describe("수동처리 창 버튼", () => {
  test("승인 버튼은 검정이고 뒤로가기는 회색이다", async () => {
    renderDialog();

    expect(await approveButton(/수동처리$/)).toHaveClass("bg-foreground");
    expect(screen.getByRole("button", { name: "뒤로가기" })).toHaveClass(
      "bg-secondary",
    );
  });
});

describe("수동처리 창 환불 정보와 환불 금액 조정", () => {
  test("이미 환불한 금액 때문에 줄였으면 최종 환불 금액 아래에 줄인 까닭을 보인다", async () => {
    context = { ...CONTEXT, amount: 10000, max_refund: 8000 };
    quote = {
      calculated: 9000,
      final: 8000,
      clamped_reason: "max",
      max_refund: 8000,
    };
    renderDialog();
    await chooseItem("[이용권] 학습진단");

    expect(
      await screen.findByText(
        "환불 금액이 최대 환불 금액 8,000원(낸 금액에서 이미 환불한 2,000원을 뺀 값)을 넘어 8,000원으로 맞췄습니다.",
      ),
    ).toBeVisible();
    expect(screen.getByLabelText("최종 환불 금액")).toHaveValue("8,000");
  });

  test("REV-01-2#4.3 환불 금액 조정을 켜면 환불 금액에 취소선이 서고 최종 환불 금액을 직접 넣으며 최대 환불 금액보다 큰 값은 최대로 맞춘다", async () => {
    renderDialog();
    await chooseItem("[이용권] 학습진단");
    await waitFor(async () =>
      expect(await approveButton()).toHaveTextContent("6,000원"),
    );
    const finalAmount = screen.getByLabelText("최종 환불 금액");
    expect(finalAmount).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "환불 금액 조정" }));

    expect(finalAmount).toBeEnabled();
    expect(screen.getByText("최대 환불 금액: 8,000원")).toBeVisible();
    expect(screen.getByText("6,000원")).toHaveClass("line-through");
    fireEvent.change(finalAmount, { target: { value: "7000" } });
    expect(await approveButton()).toHaveTextContent("7,000원 환불 수동처리");
    fireEvent.change(finalAmount, { target: { value: "9000" } });
    expect(await approveButton()).toHaveTextContent("8,000원 환불 수동처리");
  });

  test("REV-01-2#4.3 환불 금액 조정은 처음에 꺼져 있고 켜면 환불 금액 줄은 라벨까지 취소선을 긋는다", async () => {
    renderDialog();
    await chooseItem("[이용권] 학습진단");
    await screen.findByText("6,000원");
    expect(screen.getByText("환불 금액")).not.toHaveClass("line-through");

    fireEvent.click(screen.getByRole("checkbox", { name: "환불 금액 조정" }));

    expect(screen.getByText("환불 금액")).toHaveClass("line-through");
  });

  test("REV-01-2#10.8 환불 금액 조정으로 금액을 바꾼 채 사유 없이 누르면 조정 사유를 요구하고, 사유를 적으면 adjusted 로 보낸다", async () => {
    renderDialog();
    await chooseItem("[이용권] 학습진단");
    await waitFor(async () =>
      expect(await approveButton()).toHaveTextContent("6,000원"),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "환불 금액 조정" }));
    fireEvent.change(screen.getByLabelText("최종 환불 금액"), {
      target: { value: "7000" },
    });

    fireEvent.click(await approveButton());
    expect(
      await screen.findByText(
        "기준 환불액과 다르게 조정하는 경우 조정 사유를 입력해주세요.",
      ),
    ).toBeVisible();
    expect(http.post).not.toHaveBeenCalled();

    await writeReason("고객 합의");
    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/manual-refunds",
      expect.objectContaining({
        json: expect.objectContaining({
          amount: 7000,
          adjusted: true,
          reason: "고객 합의",
        }),
      }),
    );
  });

  test("환불 종류 법정대리인 취소는 이용권이 남은 항목을 모두 고르고 최대 환불 금액을 채운다", async () => {
    renderDialog();
    await writeReason();
    expect(await screen.findByLabelText("환불 종류")).toHaveValue("general");

    fireEvent.change(screen.getByLabelText("환불 종류"), {
      target: { value: "legal_guardian_cancel" },
    });

    expect(
      await screen.findByRole("heading", { name: /취소 상품/ }),
    ).toHaveTextContent("취소 상품 2");
    await waitFor(() =>
      expect(screen.getByLabelText("최종 환불 금액")).toHaveValue("8,000"),
    );
    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/manual-refunds",
      expect.objectContaining({
        json: expect.objectContaining({
          kind: "legal_guardian_cancel",
          orderItemIds: [11, 12],
          amount: 8000,
          adjusted: true,
        }),
      }),
    );
  });
});

describe("수동처리 창 환불 방법", () => {
  async function readyToApprove() {
    await chooseItem("[이용권] 학습진단");
    await writeReason();
    await waitFor(async () =>
      expect(await approveButton()).toHaveTextContent("6,000원"),
    );
  }

  test("원 결제수단으로 돌려줄 수 있는 결제는 현금 환급을 고를 수 없다(REV-01-2#7)", async () => {
    context = { ...CONTEXT, cash_allowed: false };
    renderDialog();

    expect(
      await screen.findByRole("radio", {
        name: "카드 환불 (토스페이먼츠 연동)",
      }),
    ).toBeChecked();
    expect(
      screen.queryByRole("radio", { name: "현금 환급 (수기 송금)" }),
    ).not.toBeInTheDocument();
  });

  test("처음에는 카드 환불이 골라져 있고 현금 환급을 고르면 현금처리중 등록 문구를 띄운다", async () => {
    renderDialog();
    expect(
      await screen.findByRole("radio", {
        name: "카드 환불 (토스페이먼츠 연동)",
      }),
    ).toBeChecked();
    await readyToApprove();

    fireEvent.click(
      screen.getByRole("radio", { name: "현금 환급 (수기 송금)" }),
    );
    fireEvent.click(await approveButton());
    expect(
      await screen.findByText("환불 계좌 정보를 모두 입력해주세요."),
    ).toBeVisible();
    expect(http.post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("환불 은행"), {
      target: { value: "88" },
    });
    fireEvent.change(screen.getByLabelText("환불 계좌번호"), {
      target: { value: "110-123-456" },
    });
    fireEvent.change(screen.getByLabelText("예금주"), {
      target: { value: "홍길동" },
    });
    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/manual-refunds",
      expect.objectContaining({
        json: expect.objectContaining({
          method: "cash",
          refundAccount: {
            bank: "88",
            accountNumber: "110123456",
            holder: "홍길동",
          },
        }),
      }),
    );
    expect(await toastTitle()).toHaveTextContent(
      "현금 환불 건으로 등록되었습니다. 송금 완료 후 완료 처리 목록에서 마무리해주세요.",
    );
  });

  test("학생이 결제하고 학부모 명의 환불 계좌가 있는 주문은 카드를 숨기고 현금 환급만 둔다", async () => {
    context = {
      ...CONTEXT,
      student_paid: true,
      is_virtual_account: true,
      refund_account_hint: {
        bank: "88",
        account: "110123456",
        holder: "학부모",
        parent_named: true,
      },
    };
    renderDialog();

    const cash = await screen.findByRole("radio", {
      name: "현금 환급 (수기 송금)",
    });
    expect(cash).toBeChecked();
    expect(
      screen.queryByRole("radio", { name: "카드 환불 (토스페이먼츠 연동)" }),
    ).not.toBeInTheDocument();
  });

  test.each([
    [
      "010-1234-5678",
      "학부모 명의 계좌로 받는 환불이라 토스 자동 환불이 되지 않습니다. 송금 전에 결제한 학생 휴대폰(010-1234-5678)으로 통화해 계좌를 확인해 주세요. 송금 내역에 통화 확인 시각을 같이 적어 주세요.",
    ],
    [
      null,
      "학부모 명의 계좌로 받는 환불이라 토스 자동 환불이 되지 않습니다. 송금 전에 결제한 학생에게 통화해 계좌를 확인해 주세요. 회원 정보에 휴대폰이 없습니다. 송금 내역에 통화 확인 시각을 같이 적어 주세요.",
    ],
  ])(
    "현금 전용 안내가 결제한 학생 휴대폰 %s 로 통화 확인을 안내한다",
    async (phone, notice) => {
      context = {
        ...CONTEXT,
        student_paid: true,
        payer_phone: phone,
        refund_account_hint: {
          bank: "88",
          account: "110123456",
          holder: "학부모",
          parent_named: true,
        },
      };
      renderDialog();

      expect(await screen.findByText(notice)).toBeInTheDocument();
    },
  );

  test("가상계좌 주문의 카드 환불은 환불 계좌를 힌트로 채워 받고 비어 있으면 처리하지 않는다", async () => {
    context = {
      ...CONTEXT,
      is_virtual_account: true,
      refund_account_hint: {
        bank: "88",
        account: "110123456",
        holder: "홍길동",
        parent_named: false,
      },
    };
    renderDialog();
    await readyToApprove();

    expect(screen.getByLabelText("환불 계좌번호")).toHaveValue("110123456");
    expect(screen.getByLabelText("예금주")).toHaveValue("홍길동");
    fireEvent.change(screen.getByLabelText("예금주"), {
      target: { value: "" },
    });
    fireEvent.click(await approveButton());
    expect(
      await screen.findByText("환불 계좌 정보를 모두 입력해주세요."),
    ).toBeVisible();
    expect(http.post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("예금주"), {
      target: { value: "홍길동" },
    });
    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/manual-refunds",
      expect.objectContaining({
        json: expect.objectContaining({
          method: "card",
          refundAccount: {
            bank: "88",
            accountNumber: "110123456",
            holder: "홍길동",
          },
        }),
      }),
    );
  });
});

describe("수동처리 창 요청일과 승인 결과", () => {
  async function readyToApprove() {
    await chooseItem("[이용권] 학습진단");
    await writeReason();
    await waitFor(async () =>
      expect(await approveButton()).toHaveTextContent("6,000원"),
    );
  }

  test("요청일은 결제한 회원의 오늘을 채우고 결제일부터 오늘까지만 받는다", async () => {
    renderDialog();
    await readyToApprove();

    const date = screen.getByLabelText("요청일");
    expect(date).toHaveValue("2026-12-08");
    expect(date).toHaveAttribute("min", "2026-12-01");
    expect(date).toHaveAttribute("max", "2026-12-08");

    fireEvent.change(date, { target: { value: "2026-12-09" } });
    fireEvent.click(await approveButton());

    expect(await screen.findByText("요청일을 확인해주세요.")).toBeVisible();
    expect(http.post).not.toHaveBeenCalled();
  });

  test("결제한 회원의 시간대가 없으면 요청일을 채우지 않고 안내하며 승인 버튼이 막힌다", async () => {
    context = {
      ...CONTEXT,
      payer_time_zone: null,
      time_zone_missing: true,
      today_in_payer_zone: null,
      paid_date_in_payer_zone: null,
    };
    renderDialog();

    expect(
      await screen.findByText(
        "결제한 회원의 시간대가 없어 수동처리할 수 없습니다.",
      ),
    ).toBeVisible();
    expect(screen.getByLabelText("요청일")).toHaveValue("");
    expect(await approveButton(/수동처리$/)).toBeDisabled();
  });

  test("결제사 결과를 알 수 없으면 같은 창 키로 다시 누를 수 있다(새 Idempotency-Key)", async () => {
    http.post.mockImplementationOnce(() => ({
      json: async () => {
        throw new ApiError({
          status: 502,
          code: "MANUAL_REFUND_TOSS_OUTCOME_UNKNOWN",
          detail: "결제사 응답을 확인하지 못했습니다.",
        });
      },
    }));
    const { onClose } = renderDialog();
    await readyToApprove();

    fireEvent.click(await approveButton());
    expect(await toastTitle()).toHaveTextContent("수동처리 실패");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(await approveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const initOf = (call: number) =>
      http.post.mock.calls[call]?.[1] as {
        json: unknown;
        headers: Record<string, string>;
      };
    expect(initOf(1).json).toEqual(initOf(0).json);
    expect(initOf(1).headers["Idempotency-Key"]).not.toBe(
      initOf(0).headers["Idempotency-Key"],
    );
  });

  test("확정된 거절이면 그 창은 다시 쓰지 않고 안내만 남는다", async () => {
    http.post.mockImplementation(() => ({
      json: async () => {
        throw new ApiError({
          status: 409,
          code: "WC144",
          detail:
            "다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
        });
      },
    }));
    renderDialog();
    await readyToApprove();

    fireEvent.click(await approveButton());

    expect(
      await within(screen.getByRole("dialog")).findByRole("alert"),
    ).toHaveTextContent(
      "다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
    );
    expect(await approveButton()).toBeDisabled();
    expect(http.post).toHaveBeenCalledTimes(1);
  });
});

describe("수동처리 창 법정대리인 취소 선택", () => {
  test("이용권이 남은 항목이 없는 주문은 법정대리인 취소를 고를 수 없고 이유를 적는다", async () => {
    context = {
      ...CONTEXT,
      has_live_pass: false,
      items: [{ ...CONTEXT.items[2] }],
    };
    renderDialog();

    const option = await screen.findByRole("option", {
      name: "법정대리인 취소 (이용권 없음)",
    });
    expect(option).toBeDisabled();
    expect(screen.getByRole("option", { name: "일반" })).toBeEnabled();
  });

  test("이용권이 남은 항목이 있으면 법정대리인 취소를 그대로 고를 수 있다", async () => {
    renderDialog();

    const option = await screen.findByRole("option", {
      name: "법정대리인 취소",
    });
    expect(option).toBeEnabled();
  });
});

describe("수동처리 창 청약철회 환급 기한(REV-01-2#6)", () => {
  test("견적에 기한이 있으면 요청일 아래에 환불 기한을 보인다", async () => {
    quote = { ...QUOTE, refund_due_date: "2026-12-11" };
    renderDialog();
    await chooseItem("[이용권] 학습진단");

    expect(
      (await screen.findByText("환불 기한")).parentElement,
    ).toHaveTextContent("환불 기한2026-12-11");
  });

  test("견적에 기한이 없으면 환불 기한 줄을 두지 않는다", async () => {
    quote = { ...QUOTE, refund_due_date: null };
    renderDialog();
    await chooseItem("[이용권] 학습진단");
    await screen.findByText("6,000원");

    expect(screen.queryByText("환불 기한")).not.toBeInTheDocument();
  });
});

describe("수동처리 창 구성 선택", () => {
  const PACK = "[패키지] 성장 묶음";
  const GROWTH = "9b2c7a3e-1111-4c2d-9a10-000000000001";
  const INQUIRY = "9b2c7a3e-1111-4c2d-9a10-000000000002";
  const PACK_CONTEXT = {
    ...CONTEXT,
    items: [
      {
        order_item_id: 21,
        name: PACK,
        live: true,
        revoked: false,
        components: [
          { grant_id: GROWTH, name: "성장설계" },
          { grant_id: INQUIRY, name: "심화탐구" },
        ],
      },
    ],
  };

  test("구성이 둘 이상인 항목은 구성마다 고르고, 일부를 빼면 남은 구성만 견적과 승인에 보낸다(REV-01-2#6)", async () => {
    context = PACK_CONTEXT;
    renderDialog();
    await chooseItem(PACK);
    await writeReason();
    const inquiry = screen.getByRole("checkbox", { name: "심화탐구" });
    expect(inquiry).toBeChecked();

    fireEvent.click(inquiry);

    await waitFor(() =>
      expect(http.get).toHaveBeenCalledWith(
        "admin/manual-refunds/quote",
        expect.objectContaining({
          searchParams: {
            orderId: "ORD-1",
            orderItemIds: "21",
            grantIds: GROWTH,
            requestDate: "2026-12-08",
          },
        }),
      ),
    );
    await waitFor(async () =>
      expect(await approveButton()).toHaveTextContent("6,000원"),
    );
    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/manual-refunds",
      expect.objectContaining({
        json: expect.objectContaining({
          orderItemIds: [21],
          grantIds: [GROWTH],
        }),
      }),
    );
  });

  test("고른 항목의 구성을 모두 빼면 승인 버튼이 막힌다", async () => {
    context = PACK_CONTEXT;
    renderDialog();
    await chooseItem(PACK);

    fireEvent.click(screen.getByRole("checkbox", { name: "성장설계" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "심화탐구" }));

    expect(await approveButton(/수동처리$/)).toBeDisabled();
  });

  test("법정대리인 취소는 구성을 고르지 않고 항목을 통째로 보낸다", async () => {
    context = PACK_CONTEXT;
    renderDialog();
    await chooseItem(PACK);
    fireEvent.click(screen.getByRole("checkbox", { name: "심화탐구" }));
    await writeReason();

    fireEvent.change(screen.getByLabelText("환불 종류"), {
      target: { value: "legal_guardian_cancel" },
    });

    expect(
      screen.queryByRole("checkbox", { name: "심화탐구" }),
    ).not.toBeInTheDocument();
    fireEvent.click(await approveButton());
    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(http.post.mock.calls[0]?.[1].json).not.toHaveProperty("grantIds");
  });
});
