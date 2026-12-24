// 환불 신청 줄 버튼과 환불 금액 계산 창(REV-02#5, #6, #7, REV-02-1#1, REV-01-2#1, #3, #4, #7, #8, REV-04#5, #6).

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

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get, post: http.post, patch: http.patch },
}));

import * as zone from "@winning/core/time/zone.js";
import { Toaster, toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import { callConfirmNotice } from "@/pages/admin/revenue/cashRefundNotice";
import RefundRowActions from "@/pages/admin/revenue/RefundRowActions";

const DETAIL = {
  id: 7,
  order_id: "ORD-1",
  order_name: "[이용권] 학습진단",
  amount: 8000,
  reason: "단순 변심",
  status: "approved",
  approval_status: "approved",
  reject_reason: null,
  created_at: "2026-12-01T01:00:00Z",
  payer_name: "QA학부모",
  student_name: "QA학생",
  card_only: false,
  adjusted: null,
  max_refund: 8000,
  provider_balance: null,
  sent_amount: null,
  amount_fixed: false,
  payer_account: null,
  order: {
    list_amount: 10000,
    discount_amount: 2000,
    amount: 8000,
    paid_at: "2026-11-30T01:00:00Z",
  },
};

const CASH_ITEMS = [
  {
    id: 7,
    student_name: "QA학생",
    program_name: "[이용권] 학습진단",
    refund_amount: 8000,
    processed_at: "2026-12-02T01:00:00Z",
  },
];

let detail: Record<string, unknown> = DETAIL;

beforeEach(() => {
  vi.spyOn(zone, "browserTimeZone").mockReturnValue("Asia/Seoul");
  detail = DETAIL;
  http.get.mockImplementation((path: string) => ({
    json: async () =>
      path.endsWith("/cash-pending") ? { items: CASH_ITEMS } : detail,
  }));
  http.post.mockImplementation(() => ({
    json: async () => ({ id: 7, status: "completed" }),
  }));
});

afterEach(() => {
  toast.close();
  http.get.mockReset();
  http.post.mockReset();
  http.patch.mockReset();
});

function renderActions(
  kind: "request" | "ledger",
  row: Record<string, unknown>,
  canProcess = true,
) {
  const onChanged = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundRowActions
        kind={kind}
        row={row}
        canProcess={canProcess}
        onChanged={onChanged}
      />
      <Toaster />
    </QueryClientProvider>,
  );
  return onChanged;
}

const toastTitle = () =>
  waitFor(() => {
    const title = document.querySelector('[data-slot="toast-title"]');
    if (!title) throw new Error("토스트가 아직 없다");
    return title;
  });

describe("환불 신청 목록 줄", () => {
  test("접수 건은 검토 시작만 있고 누르면 검토중으로 바꾼다", async () => {
    const onChanged = renderActions("request", { id: 7, status: "requested" });
    expect(
      screen.queryByRole("button", { name: "승인" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "검토 시작" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/refund-requests/7/transition",
      expect.objectContaining({ json: { action: "start_review" } }),
    );
    expect(await toastTitle()).toHaveTextContent("검토를 시작했습니다.");
  });

  test("검토중 건의 승인은 안내 문구를 보인다", async () => {
    renderActions("request", { id: 7, status: "reviewing" });

    fireEvent.click(screen.getByRole("button", { name: "승인" }));

    expect(await toastTitle()).toHaveTextContent(
      "환불 신청이 승인되었습니다. 환불 처리 버튼으로 마무리해주세요.",
    );
    expect(http.post).toHaveBeenCalledWith(
      "admin/refund-requests/7/transition",
      expect.objectContaining({ json: { action: "approve" } }),
    );
  });

  test("반려는 기본 사유를 채운 창을 열고 사유를 함께 보낸다", async () => {
    renderActions("request", { id: 7, status: "reviewing" });

    fireEvent.click(screen.getByRole("button", { name: "반려" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox")).toHaveValue(
      "환불 규정에 부합하지 않음",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "반려하기" }));

    expect(await toastTitle()).toHaveTextContent("환불 신청이 반려되었습니다.");
    expect(http.post).toHaveBeenCalledWith(
      "admin/refund-requests/7/transition",
      expect.objectContaining({
        json: { action: "reject", reason: "환불 규정에 부합하지 않음" },
      }),
    );
  });

  test("반려 사유를 비우면 빈 사유로 보내 서버가 '사유 미입력'으로 저장한다", async () => {
    renderActions("request", { id: 7, status: "reviewing" });

    fireEvent.click(screen.getByRole("button", { name: "반려" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), {
      target: { value: "" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "반려하기" }));

    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(
        "admin/refund-requests/7/transition",
        expect.objectContaining({ json: { action: "reject", reason: "" } }),
      ),
    );
  });

  test("환불 신청 수정 권한이 없으면 상세만 보인다", () => {
    renderActions("request", { id: 7, status: "reviewing" }, false);
    expect(screen.getByRole("button", { name: "상세" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "승인" }),
    ).not.toBeInTheDocument();
  });

  test("반려, 환불완료 건에는 처리 버튼이 없다", () => {
    renderActions("request", { id: 7, status: "completed" });
    expect(
      screen.queryByRole("button", { name: "환불처리" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "환불완료" }),
    ).not.toBeInTheDocument();
  });

  test("상세는 환불 신청 상세 창에 지정 항목과 반려 사유를 보인다", async () => {
    detail = { ...DETAIL, status: "rejected", reject_reason: "사유 미입력" };
    renderActions("request", { id: 7, status: "rejected" });

    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 신청 상세",
    });

    for (const text of [
      "ORD-1",
      "QA학생",
      "8,000원",
      "단순 변심",
      "반려",
      "사유 미입력",
    ]) {
      expect(await within(dialog).findByText(text)).toBeInTheDocument();
    }
  });
});

describe("환불 신청 상세 항목(REV-02-1#1.2)", () => {
  test("신청일시, 신청자(이름과 학생 또는 학부모), 결제한 사람이 따로 보인다", async () => {
    detail = {
      ...DETAIL,
      requester_name: "QA학부모",
      requester_role: "parent",
      payer_name: "QA결제자",
    };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 신청 상세",
    });

    const cellOf = async (label: string) =>
      (await within(dialog).findByText(label)).nextElementSibling?.textContent;
    expect(await cellOf("신청일시")).toBe("2026. 12. 01. 10:00");
    expect(await cellOf("신청자")).toBe("QA학부모 (학부모)");
    expect(await cellOf("결제한 사람")).toBe("QA결제자");
  });
});

describe("학부모 명의 계좌 신청", () => {
  test("상세에 학부모 명의 계좌라고 보인다", async () => {
    detail = { ...DETAIL, account_parent_named: true };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 신청 상세",
    });

    expect(
      await within(dialog).findByText("학부모 명의 계좌"),
    ).toBeInTheDocument();
  });

  // 계좌 확인 통화가 안 되면 송금하지 않고 반려한다(REV-02#1, REV-02#6).
  test("승인 줄에 환불처리와 함께 반려가 보이고 반려 사유를 보내 반려한다", async () => {
    const onChanged = renderActions("request", {
      id: 7,
      status: "approved",
      account_parent_named: true,
    });

    expect(screen.getByRole("button", { name: "환불처리" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "반려" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), {
      target: { value: "계좌 확인 안 됨" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "반려하기" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/refund-requests/7/transition",
      expect.objectContaining({
        json: { action: "reject", reason: "계좌 확인 안 됨" },
      }),
    );
  });

  test("REV-02#1: 계좌 확인이 안 된 신청의 반려 창은 연락이나 재신청을 청하는 사유로 채운다", async () => {
    renderActions("request", {
      id: 7,
      status: "approved",
      account_parent_named: true,
    });

    fireEvent.click(screen.getByRole("button", { name: "반려" }));

    expect(
      within(await screen.findByRole("dialog")).getByRole("textbox"),
    ).toHaveValue(
      "계좌 확인이 안 되었어요. 연락을 받으시거나 다시 신청해 주세요.",
    );
  });

  test.each([
    ["학부모 명의가 아닌 승인 줄", "approved", false],
    ["현금처리중 학부모 명의 줄", "cash_pending", true],
  ])("%s 에는 반려가 없다", (_case, status, accountParentNamed) => {
    renderActions("request", {
      id: 7,
      status,
      account_parent_named: accountParentNamed,
    });

    expect(screen.getByRole("button", { name: "환불처리" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "반려" }),
    ).not.toBeInTheDocument();
  });

  test("상세에 결제한 학생 휴대폰이 보인다", async () => {
    detail = {
      ...DETAIL,
      account_parent_named: true,
      payer_phone: "010-1234-5678",
    };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 신청 상세",
    });

    expect(
      await within(dialog).findByText("결제한 학생 휴대폰"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("010-1234-5678")).toBeInTheDocument();
  });

  test("결제한 학생 휴대폰이 없으면 상세에 없음으로 보인다", async () => {
    detail = { ...DETAIL, account_parent_named: true, payer_phone: null };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 신청 상세",
    });

    await within(dialog).findByText("결제한 학생 휴대폰");
    expect(within(dialog).getByText("없음")).toBeInTheDocument();
  });

  test("학생 명의 계좌 신청의 상세에는 그 줄이 없다", async () => {
    detail = { ...DETAIL, account_parent_named: false };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 신청 상세",
    });

    await within(dialog).findByText("ORD-1");
    expect(
      within(dialog).queryByText("학부모 명의 계좌"),
    ).not.toBeInTheDocument();
  });

  test("환불 금액 계산 창은 결제한 학생 휴대폰이 없으면 없다고 안내한다", async () => {
    detail = { ...DETAIL, account_parent_named: true, payer_phone: null };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "환불처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });

    expect(
      await within(dialog).findByText(
        "학부모 명의 계좌로 받는 환불이라 토스 자동 환불이 되지 않습니다. 송금 전에 결제한 학생에게 통화해 계좌를 확인해 주세요. 회원 정보에 휴대폰이 없습니다. 송금 내역에 통화 확인 시각을 같이 적어 주세요.",
      ),
    ).toBeInTheDocument();
  });

  test("환불 금액 계산 창은 카드 환불 선택을 없애고 현금 환급만 안내한다", async () => {
    detail = {
      ...DETAIL,
      account_parent_named: true,
      payer_phone: "010-1234-5678",
      payer_account: { bank: "88", account: "110555", holder: "QA학부모" },
    };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "환불처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });

    expect(
      await within(dialog).findByLabelText("현금 환급 (수기 송금)"),
    ).toBeChecked();
    expect(
      within(dialog).queryByLabelText("카드 환불 (토스페이먼츠 연동)"),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "학부모 명의 계좌로 받는 환불이라 토스 자동 환불이 되지 않습니다. 송금 전에 결제한 학생 휴대폰(010-1234-5678)으로 통화해 계좌를 확인해 주세요. 송금 내역에 통화 확인 시각을 같이 적어 주세요.",
      ),
    ).toBeInTheDocument();

    // REV-01-2#9: 검은 승인 버튼과 회색 뒤로가기.
    expect(
      within(dialog).getByRole("button", { name: "8,000원 환불 승인하기" }),
    ).toHaveClass("bg-foreground");
    expect(
      within(dialog).getByRole("button", { name: "뒤로가기" }),
    ).toHaveClass("bg-secondary");

    fireEvent.click(
      within(dialog).getByRole("button", { name: "8,000원 환불 승인하기" }),
    );
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(
        "admin/refund-requests/7/cash",
        expect.objectContaining({
          json: {
            amount: 8000,
            account: { bank: "88", account: "110555", holder: "QA학부모" },
          },
        }),
      ),
    );
  });
});

describe("환불 금액 계산 창", () => {
  async function openWindow() {
    renderActions("request", { id: 7, status: "approved" });
    fireEvent.click(screen.getByRole("button", { name: "환불처리" }));
    return screen.findByRole("dialog", { name: "환불 금액 계산" });
  }

  test("취소 상품, 결제 정보, 환불 정보를 차례로 보이고 최종 금액 칸은 막혀 있다", async () => {
    const dialog = await openWindow();

    expect(
      await within(dialog).findByText("[이용권] 학습진단"),
    ).toBeInTheDocument();
    const headings = within(dialog)
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent);
    expect(headings).toEqual([
      "취소 상품 1",
      "결제 정보",
      "환불 정보",
      "환불 방법",
    ]);
    expect(within(dialog).getByText("10,000원")).toBeInTheDocument();
    expect(within(dialog).getByText("2,000원")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("최종 환불 금액")).toBeDisabled();
    expect(within(dialog).getByLabelText("최종 환불 금액")).toHaveValue(
      "8,000",
    );
    expect(within(dialog).getByLabelText("환불 금액 조정")).not.toBeChecked();
  });

  test("카드 환불이 기본이고 승인하면 토스 결제취소를 요청한다", async () => {
    const dialog = await openWindow();

    expect(
      await within(dialog).findByLabelText("카드 환불 (토스페이먼츠 연동)"),
    ).toBeChecked();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "8,000원 환불 승인하기" }),
    );

    expect(await toastTitle()).toHaveTextContent(
      "토스페이먼츠 API로 환불 요청이 전송되어 처리가 완료되었습니다.",
    );
    expect(http.post).toHaveBeenCalledWith(
      "complete-refund",
      expect.objectContaining({ json: { refundRequestId: 7, amount: 8000 } }),
    );
  });

  test("토스가 환불계좌 예금주 불일치로 거절하면 서버 안내문을 그대로 보인다", async () => {
    const dialog = await openWindow();
    http.post.mockImplementation(() => ({
      json: async () => {
        throw new ApiError({
          status: 422,
          code: "REFUND_ACCOUNT_MISMATCH",
          detail:
            "환불계좌의 예금주가 결제한 구매자명과 달라 토스가 환불을 거절했습니다.",
        });
      },
    }));

    fireEvent.click(
      await within(dialog).findByRole("button", {
        name: "8,000원 환불 승인하기",
      }),
    );

    expect(await toastTitle()).toHaveTextContent("환불 처리 실패");
    expect(
      (
        await screen.findAllByText(
          "환불계좌의 예금주가 결제한 구매자명과 달라 토스가 환불을 거절했습니다.",
        )
      ).length,
    ).toBeGreaterThan(0);
  });

  test("현금 환급을 고르면 현금처리중으로 등록한다", async () => {
    detail = {
      ...DETAIL,
      payer_account: { bank: "88", account: "110555", holder: "QA학부모" },
    };
    const dialog = await openWindow();

    fireEvent.click(
      await within(dialog).findByLabelText("현금 환급 (수기 송금)"),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "8,000원 환불 승인하기" }),
    );

    expect(await toastTitle()).toHaveTextContent(
      "현금 환불 건으로 등록되었습니다. 송금 완료 후 완료 처리 목록에서 마무리해주세요.",
    );
    expect(http.post).toHaveBeenCalledWith(
      "admin/refund-requests/7/cash",
      expect.objectContaining({
        json: {
          amount: 8000,
          account: { bank: "88", account: "110555", holder: "QA학부모" },
        },
      }),
    );
  });

  test("뒤로가기는 처리하지 않고 닫는다", async () => {
    const dialog = await openWindow();
    fireEvent.click(
      await within(dialog).findByRole("button", { name: "뒤로가기" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(http.post).not.toHaveBeenCalled();
  });
});

describe("현금 환불 완료 처리", () => {
  test("완료 처리 대기 목록 안내에 학부모 명의 계좌 송금 전 통화 확인 문장이 붙는다", async () => {
    detail = { ...DETAIL, status: "cash_pending" };
    renderActions("ledger", { id: 7, status: "cash_pending" });

    fireEvent.click(screen.getByRole("button", { name: "완료 처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });
    const list = await within(dialog).findByRole("region", {
      name: "현금 환불 완료 처리 대기",
    });

    expect(
      within(list).getByText(
        "현금 환불 완료 처리 대기 목록에서 송금 증빙을 적고 완료 처리해 주세요. 학부모 명의 계좌로 보내는 건은 송금 전에 결제한 학생과 통화해 계좌를 확인하고, 송금 내역에 통화 확인 시각을 같이 적어 주세요.",
      ),
    ).toBeInTheDocument();
  });

  test("완료 처리 대기 목록은 학부모 명의 계좌 줄에만 학부모 명의 계좌라고 보인다", async () => {
    http.get.mockImplementation((path: string) => ({
      json: async () =>
        path.endsWith("/cash-pending")
          ? {
              items: [
                {
                  ...CASH_ITEMS[0],
                  source: "request",
                  account_parent_named: true,
                },
                {
                  ...CASH_ITEMS[0],
                  source: "manual",
                  account_parent_named: false,
                },
              ],
            }
          : { ...DETAIL, status: "cash_pending" },
    }));
    renderActions("ledger", { id: 7, status: "cash_pending" });

    fireEvent.click(screen.getByRole("button", { name: "완료 처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });
    const list = await within(dialog).findByRole("region", {
      name: "현금 환불 완료 처리 대기",
    });
    const rows = await within(list).findAllByRole("listitem");

    expect(rows).toHaveLength(2);
    const [named, plain] = rows as [HTMLElement, HTMLElement];
    expect(within(named).getByText("학부모 명의 계좌")).toBeInTheDocument();
    expect(
      within(plain).queryByText("학부모 명의 계좌"),
    ).not.toBeInTheDocument();
  });

  test("대장의 현금처리중 줄은 완료 처리로 창을 열고 송금 증빙이 비면 막는다", async () => {
    detail = { ...DETAIL, status: "cash_pending" };
    const onChanged = renderActions("ledger", {
      id: 7,
      status: "cash_pending",
    });

    fireEvent.click(screen.getByRole("button", { name: "완료 처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });
    const list = await within(dialog).findByRole("region", {
      name: "현금 환불 완료 처리 대기",
    });
    expect(
      within(dialog).queryByRole("button", { name: /환불 승인하기/ }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      await within(list).findByRole("button", { name: "완료 처리" }),
    );
    expect(
      await within(list).findByText("송금증 또는 송금 내역을 입력해주세요."),
    ).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();

    fireEvent.change(
      within(list).getByPlaceholderText("송금증 번호 또는 송금 내역 입력"),
      {
        target: { value: "국민 123 송금" },
      },
    );
    fireEvent.click(within(list).getByRole("button", { name: "완료 처리" }));

    expect(await toastTitle()).toHaveTextContent(
      "현금 환불이 완료 처리되었습니다.",
    );
    expect(http.post).toHaveBeenCalledWith(
      "admin/refund-requests/7/cash-complete",
      expect.objectContaining({ json: { transferProof: "국민 123 송금" } }),
    );
    expect(onChanged).toHaveBeenCalled();
  });

  test("환불 신청 목록의 현금처리중 건은 환불처리로 열어도 환불 정보 없이 완료 처리 대기 목록만 보이고 대장에 줄을 새로 올리지 않는다(REV-02#5, REV-01-2#1)", async () => {
    detail = { ...DETAIL, status: "cash_pending" };
    renderActions("request", { id: 7, status: "cash_pending" });

    fireEvent.click(screen.getByRole("button", { name: "환불처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });
    const list = await within(dialog).findByRole("region", {
      name: "현금 환불 완료 처리 대기",
    });
    expect(within(dialog).queryByText("환불 정보")).not.toBeInTheDocument();
    expect(
      within(dialog).queryByLabelText("최종 환불 금액"),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("radiogroup")).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /환불 승인하기/ }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "현금 환불 완료 처리 대기 목록에서 송금 증빙을 적고 완료 처리해 주세요. 학부모 명의 계좌로 보내는 건은 송금 전에 결제한 학생과 통화해 계좌를 확인하고, 송금 내역에 통화 확인 시각을 같이 적어 주세요.",
      ),
    ).toBeInTheDocument();

    fireEvent.change(
      await within(list).findByPlaceholderText(
        "송금증 번호 또는 송금 내역 입력",
      ),
      { target: { value: "국민 123 송금" } },
    );
    fireEvent.click(within(list).getByRole("button", { name: "완료 처리" }));
    expect(await toastTitle()).toHaveTextContent(
      "현금 환불이 완료 처리되었습니다.",
    );
    expect(http.post.mock.calls.map(([path]) => path)).toEqual([
      "admin/refund-requests/7/cash-complete",
    ]);
  });

  test("대장의 처리완료 줄에는 완료 처리가 없다", () => {
    renderActions("ledger", { id: 7, status: "completed" });
    expect(
      screen.queryByRole("button", { name: "완료 처리" }),
    ).not.toBeInTheDocument();
  });

  test("대장 상세는 상세 정보 창에 상태, 거래번호, 송금 증빙을 보인다", async () => {
    renderActions("ledger", {
      id: 7,
      status: "completed",
      processed_at: "2026-12-02T01:00:00Z",
      student_name: "QA학생",
      program_name: "[이용권] 학습진단",
      tenant_name: "한빛 학원",
      paid_amount: 8000,
      refund_amount: 8000,
      refund_method: "카드취소",
      processed_by_name: "관리자",
      reason_label: "단순 변심 (온라인 신청 #7 연계)",
      transaction_key: "tx-123",
      transfer_proof: null,
    });

    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", { name: "상세 정보" });
    for (const text of [
      "처리완료",
      "tx-123",
      "단순 변심 (온라인 신청 #7 연계)",
      "한빛 학원",
    ]) {
      expect(within(dialog).getByText(text)).toBeInTheDocument();
    }
    expect(within(dialog).queryByText("송금 증빙")).not.toBeInTheDocument();
  });
});

// 학생이 결제한 주문의 7일 안 청약철회 신청이 학부모 승인을 기다리는 동안은 접수 상태에서도 반려할 수 있다(REV-02#5). 서버는 학부모 승인 없이 이 반려를 받는다.
describe("학부모 승인 대기 학생 신청의 반려", () => {
  const WAITING = {
    id: 7,
    status: "requested",
    approval_status: "requested",
    requested_by: "student-1",
    student_profile_id: "student-1",
    within_withdrawal: true,
    student_paid: true,
  };

  test("접수 줄에 검토 시작과 함께 반려가 보이고 반려 사유를 보내 반려한다", async () => {
    const onChanged = renderActions("request", WAITING);

    expect(screen.getByRole("button", { name: "검토 시작" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "반려" }));
    fireEvent.click(await screen.findByRole("button", { name: "반려하기" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/refund-requests/7/transition",
      expect.objectContaining({
        json: { action: "reject", reason: "환불 규정에 부합하지 않음" },
      }),
    );
  });

  test.each([
    ["학부모가 이미 응답했다", { approval_status: "approved" }],
    ["학부모가 신청했다", { requested_by: "parent-1" }],
    ["7일 안 청약철회가 아니다", { within_withdrawal: false }],
    ["학생이 결제한 주문이 아니다", { student_paid: false }],
    ["이미 반려됐다", { status: "rejected" }],
  ])("%s 면 접수 줄에도 반려가 없다", (_name, patch) => {
    renderActions("request", { ...WAITING, ...patch });

    expect(
      screen.queryByRole("button", { name: "반려" }),
    ).not.toBeInTheDocument();
  });

  test("반려된 줄은 닫힌 채 처리 버튼이 없다", () => {
    renderActions("request", { ...WAITING, status: "rejected" });

    expect(
      screen.queryByRole("button", { name: "검토 시작" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "반려" }),
    ).not.toBeInTheDocument();
  });
});

describe("수동처리 건의 대장 줄", () => {
  test("대장 상세는 수동처리 줄에만 요청일을 보인다(REV-04#6)", async () => {
    renderActions("ledger", {
      id: 3,
      source: "manual",
      status: "completed",
      request_date: "2026-12-08",
      reason_label: "고객 전화 요청 (수기 접수)",
    });

    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", { name: "상세 정보" });

    expect(within(dialog).getByText("요청일")).toBeInTheDocument();
    expect(within(dialog).getByText("2026-12-08")).toBeInTheDocument();
    expect(
      within(dialog).getByText("고객 전화 요청 (수기 접수)"),
    ).toBeInTheDocument();
  });

  test("온라인 신청 줄의 대장 상세에는 요청일이 없다", async () => {
    renderActions("ledger", {
      id: 7,
      source: "request",
      status: "completed",
      request_date: null,
    });

    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", { name: "상세 정보" });

    expect(within(dialog).queryByText("요청일")).not.toBeInTheDocument();
  });

  test("수동처리 줄의 완료 처리는 환불 신청 상세를 읽지 않고 수동처리 완료 처리 주소로 보낸다", async () => {
    http.get.mockImplementation((path: string) => ({
      json: async () => {
        if (path.endsWith("/cash-pending")) {
          return {
            items: [
              { ...CASH_ITEMS[0], id: 3, source: "manual" },
              { ...CASH_ITEMS[0], id: 3, source: "request" },
            ],
          };
        }
        throw new Error(`읽으면 안 되는 주소 ${path}`);
      },
    }));
    renderActions("ledger", {
      id: 3,
      source: "manual",
      status: "cash_pending",
    });

    for (const [index, proof] of ["수동 송금", "온라인 송금"].entries()) {
      // 완료 처리가 끝나면 창이 닫히므로 다음 건은 다시 연다.
      fireEvent.click(screen.getByRole("button", { name: "완료 처리" }));
      const dialog = await screen.findByRole("dialog", {
        name: "환불 금액 계산",
      });
      const list = await within(dialog).findByRole("region", {
        name: "현금 환불 완료 처리 대기",
      });
      const items = await within(list).findAllByRole("listitem");
      expect(items).toHaveLength(2);
      const item = items[index] as HTMLElement;
      fireEvent.change(
        within(item).getByPlaceholderText("송금증 번호 또는 송금 내역 입력"),
        { target: { value: proof } },
      );
      fireEvent.click(within(item).getByRole("button", { name: "완료 처리" }));
      await waitFor(() => expect(http.post).toHaveBeenCalledTimes(index + 1));
      await waitFor(() =>
        expect(
          screen.queryByRole("dialog", { name: "환불 금액 계산" }),
        ).not.toBeInTheDocument(),
      );
    }

    expect(http.post).toHaveBeenNthCalledWith(
      1,
      "admin/manual-refunds/3/cash-complete",
      expect.objectContaining({ json: { transferProof: "수동 송금" } }),
    );
    expect(http.post).toHaveBeenNthCalledWith(
      2,
      "admin/refund-requests/3/cash-complete",
      expect.objectContaining({ json: { transferProof: "온라인 송금" } }),
    );
    expect(http.get).not.toHaveBeenCalledWith(
      "admin/refund-requests/3",
      expect.anything(),
    );
  });
});

// 시스템이 만든 늦은 승인 환불은 결제수단(카드, 간편결제, 계좌이체, 가상계좌)과 상관없이 토스 취소로만 돌려준다(사용자 결정 2026-12-07, 카드가맹점 표준약관 제5조 ⑦, REV-01-2#7).
describe("토스 취소로만 돌려주는 시스템 환불 신청", () => {
  // 시스템 신청은 늘 결제 전액을 돌려준다(캐논 결정 2026-12-07). 최종 환불 금액은 고칠 수 없다(서버도 WC135 로 막는다).
  test("최종 환불 금액과 환불 금액 조정 체크는 고칠 수 없다", async () => {
    detail = {
      ...DETAIL,
      account_parent_named: false,
      card_only: true,
      amount_fixed: true,
    };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "환불처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });

    expect(
      await within(dialog).findByLabelText("최종 환불 금액"),
    ).toBeDisabled();
    expect(within(dialog).getByLabelText("환불 금액 조정")).toBeDisabled();
  });

  // 학부모 명의 계좌로 받는 건은 시스템 신청도 현금 환급만 있다(REV-02#1). 서버는 이 신청에 card_only 를 내리지 않는다.
  test("학부모 명의 계좌의 시스템 신청은 현금 환급 하나를 골라 둔다", async () => {
    detail = {
      ...DETAIL,
      account_parent_named: true,
      created_by_system: true,
      card_only: false,
    };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "환불처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });

    expect(
      await within(dialog).findByLabelText("현금 환급 (수기 송금)"),
    ).toBeChecked();
    expect(
      within(dialog).queryByLabelText("카드 환불 (토스페이먼츠 연동)"),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(/토스 자동 환불이 되지 않습니다/),
    ).toBeInTheDocument();
  });

  test("환불 금액 계산 창은 현금 환급 선택을 보이지 않는다", async () => {
    detail = { ...DETAIL, account_parent_named: false, card_only: true };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "환불처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });

    expect(
      await within(dialog).findByLabelText("카드 환불 (토스페이먼츠 연동)"),
    ).toBeChecked();
    expect(
      within(dialog).queryByLabelText("현금 환급 (수기 송금)"),
    ).not.toBeInTheDocument();
  });

  test("토스가 취소 불가라고 답한 뒤(card_only 아님)에는 현금 환급을 고를 수 있다", async () => {
    detail = { ...DETAIL, account_parent_named: false, card_only: false };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "환불처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });

    expect(
      await within(dialog).findByLabelText("현금 환급 (수기 송금)"),
    ).toBeInTheDocument();
  });

  test("토스가 거절한 시스템 환불의 학부모 명의 계좌 건은 학생 휴대폰이 든 통화 확인 안내가 보인다", async () => {
    detail = {
      ...DETAIL,
      account_parent_named: true,
      created_by_system: true,
      card_only: false,
      payer_phone: "010-1234-5678",
    };
    renderActions("request", { id: 7, status: "approved" });

    fireEvent.click(screen.getByRole("button", { name: "환불처리" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 금액 계산",
    });

    expect(
      await within(dialog).findByText(
        new RegExp(callConfirmNotice("010-1234-5678").replace(/[()]/g, "\\$&")),
      ),
    ).toBeInTheDocument();
  });
});

describe("신청 상세의 관리자 메모", () => {
  async function openDetail(canProcess = true) {
    renderActions("request", { id: 7, status: "approved" }, canProcess);
    fireEvent.click(screen.getByRole("button", { name: "상세" }));
    const dialog = await screen.findByRole("dialog", {
      name: "환불 신청 상세",
    });
    return within(dialog);
  }

  test("REV-02-1#2.3: 메모를 고쳐 저장하면 메모만 서버 API 로 보낸다", async () => {
    detail = { ...DETAIL, admin_memo: "통화 예정" };
    http.patch.mockImplementation(() => ({
      json: async () => ({ id: 7, admin_memo: "통화 완료" }),
    }));
    const dialog = await openDetail();
    const memo = await dialog.findByRole("textbox", { name: "관리자 메모" });
    expect(memo).toHaveValue("통화 예정");
    expect(memo).toHaveAttribute("maxlength", "2000");

    fireEvent.change(memo, { target: { value: "통화 완료" } });
    fireEvent.click(dialog.getByRole("button", { name: "저장" }));

    expect(await toastTitle()).toHaveTextContent("관리자 메모를 저장했습니다.");
    expect(http.patch).toHaveBeenCalledWith("admin/refund-requests/7/memo", {
      json: { memo: "통화 완료" },
    });
  });

  test("REV-02-1#2.5: 수정 권한이 없으면 메모를 읽기만 한다", async () => {
    detail = { ...DETAIL, admin_memo: "통화 예정" };
    const dialog = await openDetail(false);

    expect(
      await dialog.findByRole("textbox", { name: "관리자 메모" }),
    ).toHaveAttribute("readonly");
    expect(dialog.queryByRole("button", { name: "저장" })).toBeNull();
  });

  test.each([
    ["환불완료", { status: "completed" }],
    ["반려", { status: "rejected" }],
    ["취소(학부모 반려)", { approval_status: "rejected" }],
  ])(
    "REV-02-1#2.6: %s 로 닫힌 신청의 메모는 고치지 않는다",
    async (_name, patch) => {
      detail = { ...DETAIL, admin_memo: "통화 예정", ...patch };
      const dialog = await openDetail();

      expect(
        await dialog.findByRole("textbox", { name: "관리자 메모" }),
      ).toHaveAttribute("readonly");
      expect(dialog.queryByRole("button", { name: "저장" })).toBeNull();
    },
  );
});

describe("현금처리중 줄 정정(REV-04#8)", () => {
  const CASH_LINE = { id: 7, source: "request", status: "cash_pending" };

  test("현금처리중 줄에만 정정 버튼이 있고 처리완료와 정정 줄에는 없다", () => {
    renderActions("ledger", CASH_LINE);
    expect(screen.getByRole("button", { name: "정정" })).toBeInTheDocument();
  });

  test.each([
    ["처리완료", { id: 7, source: "request", status: "completed" }],
    ["정정한 원래 줄", { id: 3, source: "corrected", status: "corrected" }],
    ["음수 정정 줄", { id: 3, source: "correction", status: "corrected" }],
  ])("%s 에는 정정과 완료 처리가 없다", (_name, row) => {
    renderActions("ledger", row);

    expect(
      screen.queryByRole("button", { name: "정정" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "완료 처리" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "상세" })).toBeInTheDocument();
  });

  test("환불처리 권한이 없으면 정정 버튼이 없다", () => {
    renderActions("ledger", CASH_LINE, false);

    expect(
      screen.queryByRole("button", { name: "정정" }),
    ).not.toBeInTheDocument();
  });

  test("사유가 비면 막고, 사유를 적으면 줄의 원천과 id 로 정정을 보낸다", async () => {
    http.post.mockImplementation(() => ({ json: async () => ({ id: 31 }) }));
    const onChanged = renderActions("ledger", {
      id: 7,
      source: "manual",
      status: "cash_pending",
    });

    fireEvent.click(screen.getByRole("button", { name: "정정" }));
    const dialog = await screen.findByRole("dialog", { name: "대장 줄 정정" });
    fireEvent.click(within(dialog).getByRole("button", { name: "정정하기" }));
    expect(
      await within(dialog).findByText("정정 사유를 입력해주세요."),
    ).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();

    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "정정 사유" }),
      {
        target: { value: "송금하지 못함" },
      },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "정정하기" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/refund-requests/cash-pending/manual/7/correct",
      expect.objectContaining({ json: { reason: "송금하지 못함" } }),
    );
    expect(await toastTitle()).toHaveTextContent("대장 줄을 정정했습니다.");
  });

  test("이미 처리한 줄이면 실패를 알리고 창을 닫지 않는다", async () => {
    http.post.mockImplementation(() => ({
      json: async () => {
        throw new ApiError({
          status: 409,
          code: "WC036",
          detail: "지금 상태에서는 이 처리를 할 수 없습니다.",
        });
      },
    }));
    const onChanged = renderActions("ledger", CASH_LINE);

    fireEvent.click(screen.getByRole("button", { name: "정정" }));
    const dialog = await screen.findByRole("dialog", { name: "대장 줄 정정" });
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "정정 사유" }),
      {
        target: { value: "송금하지 못함" },
      },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "정정하기" }));

    expect(await toastTitle()).toHaveTextContent("대장 줄 정정 실패");
    expect(onChanged).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "대장 줄 정정" }),
    ).toBeInTheDocument();
  });
});
