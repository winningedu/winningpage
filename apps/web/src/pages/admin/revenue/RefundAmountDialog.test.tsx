// 환불 신청에서 연 환불 금액 계산 창(REV-01-2: #5 금액 조정, #7 환불 방법, #9 승인).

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

const accessLog = vi.hoisted(() => ({ verify: vi.fn(), write: vi.fn() }));

vi.mock("@/lib/adminAccessLog", () => ({
  verifyAdminPassword: accessLog.verify,
  writeAdminAccessLog: accessLog.write,
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get, post: http.post },
}));

import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { Toaster, toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import RefundAmountDialog from "@/pages/admin/revenue/RefundAmountDialog";

const DETAIL = {
  id: 7,
  order_id: "o1",
  order_name: "학습진단 1개월",
  amount: 5000,
  reason: "단순 변심",
  status: "approved",
  approval_status: "approved",
  reject_reason: null,
  created_at: "2026-12-02T00:00:00Z",
  payer_name: "QA학부모",
  student_name: "QA학생",
  account_parent_named: false,
  payer_phone: null,
  card_only: false,
  adjusted: null,
  max_refund: 8000,
  provider_balance: null,
  sent_amount: null,
  amount_fixed: false,
  account_rejected: false,
  payer_account: null,
  order: {
    list_amount: 10000,
    discount_amount: 2000,
    amount: 8000,
    paid_at: "2026-12-01T01:00:00Z",
  },
};

let detail: Record<string, unknown> = DETAIL;

beforeEach(() => {
  detail = DETAIL;
  http.get.mockImplementation(() => ({ json: async () => detail }));
  http.post.mockImplementation(() => ({ json: async () => ({}) }));
});

afterEach(() => {
  toast.close();
  vi.clearAllMocks();
});

function renderDialog() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RefundAmountDialog
        refundRequestId={7}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />
      <Toaster />
    </QueryClientProvider>,
  );
}

const approveButton = () =>
  screen.findByRole("button", { name: /환불 승인하기$/ });

function failApproval(status: number, code: string, message: string) {
  http.post.mockImplementation(() => ({
    json: async () => {
      throw new ApiError({ status, code, detail: message });
    },
  }));
}

describe("승인이 거절된 창(REV-01-2#9)", () => {
  test("서버가 처리하지 않은 창은 안내를 남기고 다시 누르지 못한다", async () => {
    failApproval(
      409,
      "WC036",
      "이미 처리된 신청입니다. 창을 다시 열어 주세요.",
    );
    renderDialog();

    fireEvent.click(await approveButton());

    expect(
      await within(screen.getByRole("dialog")).findByRole("alert"),
    ).toHaveTextContent("이미 처리된 신청입니다. 창을 다시 열어 주세요.");
    expect(await approveButton()).toBeDisabled();
  });

  test("결과를 알 수 없는 실패는 같은 창에서 다시 누를 수 있다", async () => {
    failApproval(502, "TOSS_OUTCOME_UNKNOWN", "결제사 응답을 받지 못했습니다.");
    renderDialog();

    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await approveButton()).toBeEnabled());
    expect(
      within(screen.getByRole("dialog")).queryByRole("alert"),
    ).not.toBeInTheDocument();
  });
});

describe("토스가 환불 계좌를 거절한 신청(REV-02#1)", () => {
  test("직접 받은 계좌를 넣어 카드 환불을 다시 보낸다", async () => {
    detail = { ...DETAIL, account_rejected: true };
    renderDialog();

    await screen.findByRole("combobox", { name: "환불 은행" });
    fireEvent.click(await approveButton());
    expect(
      screen.getByText("환불 계좌 정보를 모두 입력해주세요."),
    ).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("combobox", { name: "환불 은행" }), {
      target: { value: "88" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "환불 계좌번호" }), {
      target: { value: "110-123-456" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "예금주" }), {
      target: { value: "QA학부모" },
    });
    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(http.post.mock.calls[0]?.[1]?.json).toEqual({
      refundRequestId: 7,
      amount: 5000,
      account: { bank: "88", account: "110123456", holder: "QA학부모" },
    });
  });

  test("창에서 계좌가 거절되면 다시 읽어 계좌 입력과 현금 환급을 보인다", async () => {
    detail = { ...DETAIL, card_only: true };
    http.post.mockImplementation(() => ({
      json: async () => {
        detail = { ...DETAIL, account_rejected: true };
        throw new ApiError({
          status: 400,
          code: "REFUND_ACCOUNT_MISMATCH",
          detail: "환불 계좌가 거절되었습니다.",
        });
      },
    }));
    renderDialog();
    await approveButton();
    expect(screen.queryByRole("radio", { name: /현금 환급/ })).toBeNull();

    fireEvent.click(await approveButton());

    expect(
      await screen.findByRole("combobox", { name: "환불 은행" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: /현금 환급/ }),
    ).toBeInTheDocument();
  });
});

const finalAmount = () => screen.getByLabelText("최종 환불 금액");
const adjustCheck = () =>
  screen.findByRole("checkbox", { name: "환불 금액 조정" });
const typeAmount = (value: string) =>
  fireEvent.change(finalAmount(), { target: { value } });
const reasonInput = () => screen.getByRole("textbox", { name: "사유입력 :" });
const typeReason = (value: string) =>
  fireEvent.change(reasonInput(), { target: { value } });
const sentJson = () => http.post.mock.calls[0]?.[1]?.json;

describe("환불 금액 조정(REV-01-2#5)", () => {
  test("체크를 켜면 금액과 사유를 넣고 버튼과 전송이 넣은 금액을 따른다", async () => {
    renderDialog();

    const check = await adjustCheck();
    expect(check).not.toBeChecked();
    expect(finalAmount()).toBeDisabled();
    expect(
      screen.queryByText("최대 환불 금액: 8,000원"),
    ).not.toBeInTheDocument();
    fireEvent.click(check);

    expect(finalAmount()).toBeEnabled();
    expect(finalAmount()).toHaveValue("5,000");
    expect(screen.getByText("5,000원", { selector: "dd" })).toHaveClass(
      "line-through",
    );
    expect(screen.getByText("최대 환불 금액: 8,000원")).toBeInTheDocument();
    typeAmount("4000");
    typeReason(" 일부 이용 ");
    fireEvent.click(
      screen.getByRole("button", { name: "4,000원 환불 승인하기" }),
    );

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(sentJson()).toEqual({
      refundRequestId: 7,
      amount: 4000,
      adjustReason: "일부 이용",
    });
  });
});

describe("현금 환급의 받는 계좌(REV-01-2#7)", () => {
  const cashRadio = () => screen.findByRole("radio", { name: /현금 환급/ });

  test("계좌를 넣지 않으면 보내지 않고, 넣은 계좌를 함께 보낸다", async () => {
    renderDialog();
    fireEvent.click(await cashRadio());
    fireEvent.click(await approveButton());
    expect(
      screen.getByText("환불 계좌 정보를 모두 입력해주세요."),
    ).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("combobox", { name: "환불 은행" }), {
      target: { value: "88" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "환불 계좌번호" }), {
      target: { value: "110-123-456" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "예금주" }), {
      target: { value: "QA학부모" },
    });
    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(sentJson()).toEqual({
      amount: 5000,
      account: { bank: "88", account: "110123456", holder: "QA학부모" },
    });
  });

  test("결제한 사람이 마이페이지에서 넣은 계좌를 미리 채운다", async () => {
    detail = {
      ...DETAIL,
      payer_account: { bank: "88", account: "110555", holder: "QA학부모" },
    };
    renderDialog();
    fireEvent.click(await cashRadio());

    expect(screen.getByRole("combobox", { name: "환불 은행" })).toHaveValue(
      "88",
    );
    expect(screen.getByRole("textbox", { name: "환불 계좌번호" })).toHaveValue(
      "110555",
    );
    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(sentJson()).toEqual({
      amount: 5000,
      account: { bank: "88", account: "110555", holder: "QA학부모" },
    });
  });

  test("카드 환불에는 저장된 계좌를 보이지 않는다", async () => {
    detail = {
      ...DETAIL,
      payer_account: { bank: "88", account: "110555", holder: "QA학부모" },
    };
    renderDialog();
    await approveButton();

    expect(
      screen.queryByRole("textbox", { name: "환불 계좌번호" }),
    ).not.toBeInTheDocument();
  });
});

describe("환불 금액의 상한(REV-01-2#4, #5)", () => {
  const PAID =
    "환불 금액이 최대 환불 금액 3,000원(낸 금액에서 이미 환불한 5,000원을 뺀 값)을 넘어 3,000원으로 맞췄습니다.";
  const PROVIDER = "결제사에서 취소할 수 있는 금액 2,000원으로 맞췄습니다.";

  test("이미 환불한 금액 때문에 줄이면 안내하고 줄인 금액을 사유 없이 보낸다", async () => {
    detail = { ...DETAIL, max_refund: 3000 };
    renderDialog();

    expect(await screen.findByText(PAID)).toBeInTheDocument();
    expect(finalAmount()).toHaveValue("3,000");
    fireEvent.click(
      screen.getByRole("button", { name: "3,000원 환불 승인하기" }),
    );

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(sentJson()).toEqual({ refundRequestId: 7, amount: 3000 });
  });

  test("카드 환불은 결제사 상한으로 줄이고 현금 환급은 그 상한을 쓰지 않는다", async () => {
    detail = { ...DETAIL, provider_balance: 2000 };
    renderDialog();

    expect(await screen.findByText(PROVIDER)).toBeInTheDocument();
    expect(finalAmount()).toHaveValue("2,000");
    fireEvent.click(screen.getByLabelText("현금 환급 (수기 송금)"));

    expect(screen.queryByText(PROVIDER)).not.toBeInTheDocument();
    expect(finalAmount()).toHaveValue("5,000");
  });

  test("조정할 때 상한보다 큰 금액은 넣지 못한다", async () => {
    renderDialog();

    fireEvent.click(await adjustCheck());
    typeAmount("9000");

    expect(finalAmount()).toHaveValue("8,000");
    expect(
      screen.getByRole("button", { name: "8,000원 환불 승인하기" }),
    ).toBeInTheDocument();
  });
});

describe("조정 사유와 다시 보내기(REV-01-2#5)", () => {
  const REASON_REQUIRED =
    "기준 환불액과 다르게 조정하는 경우 조정 사유를 입력해주세요.";

  test("기준 환불액과 다르게 조정하고 사유를 비우면 보내지 않는다", async () => {
    renderDialog();

    fireEvent.click(await adjustCheck());
    typeAmount("4000");
    fireEvent.click(await approveButton());

    expect(screen.getByText(REASON_REQUIRED)).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();
  });

  test("조정한 신청은 넣었던 금액과 사유를 채워 연다", async () => {
    detail = { ...DETAIL, adjusted: { amount: 4000, reason: "일부 이용" } };
    renderDialog();

    expect(await adjustCheck()).toBeChecked();
    expect(finalAmount()).toHaveValue("4,000");
    expect(reasonInput()).toHaveValue("일부 이용");
  });

  test("결제사에 이미 보낸 금액은 바꾸지 못하고 그 금액으로 다시 보낸다", async () => {
    // 취소가 나간 뒤에는 balanceAmount 가 줄어 있다.
    detail = {
      ...DETAIL,
      sent_amount: 5000,
      provider_balance: 3000,
      max_refund: 8000,
    };
    renderDialog();

    expect(await adjustCheck()).toBeDisabled();
    expect(finalAmount()).toHaveValue("5,000");
    fireEvent.click(
      screen.getByRole("button", { name: "5,000원 환불 승인하기" }),
    );

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(sentJson()).toEqual({ refundRequestId: 7, amount: 5000 });
  });

  test("이미 보낸 금액과 다르다는 거절은 창을 다시 열게 하고 다시 누르지 못한다", async () => {
    failApproval(409, "WC166", "창을 다시 열어 주세요.");
    renderDialog();

    fireEvent.click(await approveButton());

    expect(
      await within(screen.getByRole("dialog")).findByRole("alert"),
    ).toHaveTextContent("창을 다시 열어 주세요.");
    expect(await approveButton()).toBeDisabled();
  });

  test("최종 환불 금액을 비우면 보내지 않는다", async () => {
    renderDialog();

    fireEvent.click(await adjustCheck());
    typeAmount("");
    typeReason("일부 이용");
    fireEvent.click(await approveButton());

    expect(screen.getByText("환불 금액을 확인해주세요.")).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();
  });
});

const CASH_ITEM = {
  id: 3,
  source: "manual",
  student_name: "QA학생",
  program_name: "[이용권] 학습진단",
  refund_amount: 8000,
  processed_at: "2026-12-02T01:00:00Z",
  account_parent_named: false,
  refund_bank: "88",
  refund_account_masked: "********6789",
  refund_holder: "홍길동",
};

function serveCashPending(items: unknown[], extra: (path: string) => unknown) {
  detail = { ...DETAIL, status: "cash_pending" };
  http.get.mockImplementation((path: string) => ({
    json: async () => {
      if (path.endsWith("/cash-pending")) return { items };
      return extra(path) ?? detail;
    },
  }));
}

const cashList = () =>
  screen.findByRole("region", { name: "현금 환불 완료 처리 대기" });

describe("현금 환불 완료 처리 대기의 받는 계좌(REV-01-2#8)", () => {
  test("은행, 끝 네 자리만 보이는 계좌번호, 예금주를 보인다", async () => {
    serveCashPending([CASH_ITEM], () => undefined);
    renderDialog();

    const row = await within(await cashList()).findByRole("listitem");

    expect(row).toHaveTextContent("신한은행 ********6789 홍길동");
  });

  test("전체 번호는 줄 하나를 주는 API 로 받아 그 줄에 보인다", async () => {
    serveCashPending([CASH_ITEM], (path) =>
      path.endsWith("/cash-pending/manual/3/account")
        ? { refund_account: "110123456789" }
        : undefined,
    );
    renderDialog();
    const list = await cashList();

    expect(within(list).queryByText(/110123456789/)).not.toBeInTheDocument();
    fireEvent.click(
      await within(list).findByRole("button", { name: "계좌번호 전체 보기" }),
    );

    expect(await within(list).findByText(/110123456789/)).toBeInTheDocument();
  });
});

function captureDownload() {
  const blobs: Blob[] = [];
  URL.createObjectURL = vi.fn((blob: Blob) => {
    blobs.push(blob);
    return "blob:csv";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  return blobs;
}

const readText = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

describe("현금 환불 대기 목록 내려받기(REV-01-2#8, REV-01#18)", () => {
  const items = [{ ...CASH_ITEM, refund_account_masked: "***1234" }];
  const exportItem = {
    id: 3,
    source: "manual",
    student_name: "QA학생",
    program_name: "[이용권] 학습진단",
    refund_amount: 8000,
    processed_at: "2026-12-02T01:00:00Z",
    account_parent_named: false,
    refund_bank: "88",
    refund_account: "0001234",
    refund_holder: "홍길동",
  };

  test("사유와 비밀번호 확인 뒤 앞자리 0 까지 살린 전체 계좌번호를 파일로 받는다", async () => {
    const blobs = captureDownload();
    accessLog.verify.mockResolvedValue({ ok: true });
    accessLog.write.mockResolvedValue({ ok: true });
    serveCashPending(items, (path) =>
      path.endsWith("/cash-pending/export")
        ? { items: [exportItem] }
        : undefined,
    );
    renderDialog();
    const list = await cashList();
    await within(list).findByRole("listitem");

    fireEvent.click(
      within(list).getByRole("button", { name: "엑셀 다운로드" }),
    );
    expect(http.get).not.toHaveBeenCalledWith(
      "admin/refund-requests/cash-pending/export",
    );
    fireEvent.change(await screen.findByLabelText("관리자 비밀번호"), {
      target: { value: "pw" },
    });
    fireEvent.change(screen.getByLabelText("사유 (필수)"), {
      target: { value: "송금 처리" },
    });
    fireEvent.click(screen.getByRole("button", { name: "확인" }));

    await waitFor(() => expect(blobs).toHaveLength(1));
    const csv = await readText(blobs[0] as Blob);
    expect(csv.split("\n")[0]).toBe(
      '"수강자명","프로그램","환불 금액","처리일시","은행","계좌번호","예금주","학부모 명의 계좌"',
    );
    expect(csv).toContain('"신한은행","\t0001234","홍길동","아니오"');
    expect(accessLog.write).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "download",
        resourceKey: "refundRequests",
        rowCount: 1,
      }),
    );
    expect(
      await screen.findByText(/CSV 파일이 다운로드되었습니다/),
    ).toBeInTheDocument();
  });
});

describe("취소 상품의 사용 횟수와 유효기간(REV-01-2#2)", () => {
  const row = async (label: string) =>
    (await screen.findByText(label, { selector: "dt" })).nextElementSibling;

  test.each([
    [{ used: 3, total: 20, months: 1, days: null }, "3회/20회", "1개월"],
    [{ used: null, total: null, months: null, days: 30 }, "", "30일"],
    [null, "", ""],
  ])("%o 이면 %s, %s 를 보인다", async (usage, used, validity) => {
    detail = { ...DETAIL, pass_usage: usage };
    renderDialog();

    expect((await row("사용 횟수"))?.textContent).toBe(used);
    expect((await row("유효기간"))?.textContent).toBe(validity);
  });
});

describe("청약철회 환급 기한(REV-01-2#6)", () => {
  test("기한이 있는 신청은 환불 기한을 보인다", async () => {
    detail = { ...DETAIL, refund_due_date: "2026-12-07" };
    renderDialog();

    expect(
      (await screen.findByText("환불 기한")).parentElement,
    ).toHaveTextContent("환불 기한2026-12-07");
  });

  test("기한이 없는 신청은 환불 기한 줄을 두지 않는다", async () => {
    detail = { ...DETAIL, refund_due_date: null };
    renderDialog();
    await approveButton();

    expect(screen.queryByText("환불 기한")).not.toBeInTheDocument();
  });
});

test("결제일시는 점 표기로 보인다", async () => {
  renderDialog();

  const label = await screen.findByText("결제일시");
  expect(label.nextElementSibling?.textContent).toBe(
    formatDateTimeDotted("2026-12-01T01:00:00Z"),
  );
});
