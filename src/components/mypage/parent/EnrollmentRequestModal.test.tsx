import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";
import EnrollmentRequestModal from "./EnrollmentRequestModal";

const ORDER = { id: "o1", order_name: "테스트 주문", amount: 10000 };
const RESPONDED = {
  items: [
    {
      order_id: "o1",
      status: "canceled",
      approval_status: "rejected",
      amount: 10000,
      discount_amount: 0,
      applied_coupon_ids: [],
      skipped_coupon_ids: [],
    },
  ],
};

function LocationProbe() {
  const location = useLocation();
  return (
    <p data-testid="location">{`${location.pathname}${location.search}`}</p>
  );
}

function renderModal(
  onRejected = vi.fn(),
  order: Record<string, unknown> = ORDER,
) {
  render(
    <MemoryRouter>
      <LocationProbe />
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        <EnrollmentRequestModal
          open
          order={order as typeof ORDER}
          onClose={() => {}}
          onRejected={onRejected}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return onRejected;
}

function startReject(reason: string) {
  fireEvent.click(screen.getByRole("button", { name: "반려" }));
  if (reason) {
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: reason },
    });
  }
  fireEvent.click(screen.getByRole("button", { name: "반려하기" }));
}

beforeEach(() => {
  mocks.post.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("EnrollmentRequestModal 반려", () => {
  it("사유를 적고 반려하면 앞뒤 공백을 뗀 사유와 Idempotency-Key 로 서버에 보내고 끝나면 알린다", async () => {
    mocks.post.mockResolvedValue(RESPONDED);
    const onRejected = renderModal();

    startReject("  잘못 신청  ");

    await waitFor(() => expect(onRejected).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "checkout/respond-enrollment",
      expect.objectContaining({
        json: { orderId: "o1", approve: false, rejectReason: "잘못 신청" },
        headers: { "Idempotency-Key": expect.any(String) },
      }),
    );
  });

  it("사유가 비면 서버를 부르지 않고 안내한다", () => {
    const onRejected = renderModal();

    startReject("");

    expect(screen.getByText("반려 사유를 입력해 주세요.")).toBeVisible();
    expect(mocks.post).not.toHaveBeenCalled();
    expect(onRejected).not.toHaveBeenCalled();
  });

  it.each([
    ["ORDER_NOT_FOUND", "요청을 찾을 수 없습니다."],
    ["NOT_ORDER_PARENT", "이 요청에 응답할 권한이 없습니다."],
    ["ORDER_NOT_PENDING", "이미 처리된 요청입니다."],
    ["REJECT_REASON_REQUIRED", "반려 사유를 입력해 주세요."],
    ["PAYMENT_IN_PROGRESS", "학생이 지금 결제하고 있어 반려할 수 없습니다."],
    ["INTERNAL_ERROR", "처리에 실패했습니다. 잠시 후 다시 시도해 주세요."],
  ])("서버 오류 %s 는 안내 문구로 보이고 알리지 않는다", async (code, text) => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 409, code, detail: "서버 원문" }),
    );
    const onRejected = renderModal();

    startReject("사유");

    expect(await screen.findByText(text)).toBeVisible();
    expect(onRejected).not.toHaveBeenCalled();
  });

  it("처리 중에는 반려하기 버튼을 막는다", async () => {
    mocks.post.mockReturnValue(new Promise(() => {}));
    renderModal();

    startReject("사유");

    expect(
      await screen.findByRole("button", { name: "처리 중..." }),
    ).toBeDisabled();
  });
});

// 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가), (마): 학부모는 결제 없이 동의만 할 수 있고,
// 동의한 주문은 학생만 결제하므로 학부모에게는 결제 버튼이 없다. 동의 뒤에도 반려는 할 수 있다.
describe("EnrollmentRequestModal 동의", () => {
  it("승인 전 주문에는 동의 버튼이 있고 누르면 동의 화면으로 간다", () => {
    renderModal(vi.fn(), {
      ...ORDER,
      approval_status: "requested",
      approval_method: "parent_pays",
    });

    fireEvent.click(screen.getByRole("button", { name: "동의" }));

    expect(screen.getByTestId("location")).toHaveTextContent(
      "/checkout?order=o1&consent=1",
    );
  });

  it("동의한 주문은 결제 버튼과 동의 버튼이 없고 반려는 할 수 있다", () => {
    renderModal(vi.fn(), {
      ...ORDER,
      approval_status: "approved",
      approval_method: "consent_only",
    });

    expect(
      screen.queryByRole("button", { name: "결제" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "동의" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "반려" })).toBeInTheDocument();
  });

  it("자녀가 본인 결제할 수 없으면 동의 버튼을 숨기고 생년월일 안내를 보이며 닫기 반려 결제는 그대로다", () => {
    renderModal(vi.fn(), {
      ...ORDER,
      approval_status: "requested",
      approval_method: "parent_pays",
      student_can_pay_alone: false,
    });

    expect(
      screen.queryByRole("button", { name: "동의" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "자녀가 만 14세 미만이거나 생년월일을 입력하지 않았으면 동의만 할 수 없어요. 직접 결제해 주세요.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "닫기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "반려" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "결제" })).toBeInTheDocument();
  });

  it("자녀가 본인 결제할 수 있으면 동의 버튼이 있고 안내는 없다", () => {
    renderModal(vi.fn(), {
      ...ORDER,
      approval_status: "requested",
      approval_method: "parent_pays",
      student_can_pay_alone: true,
    });

    expect(screen.getByRole("button", { name: "동의" })).toBeInTheDocument();
    expect(screen.queryByText(/생년월일/)).not.toBeInTheDocument();
  });

  it("이미 수락한 주문은 본인 결제 불가여도 생년월일 안내를 보이지 않는다", () => {
    renderModal(vi.fn(), {
      ...ORDER,
      approval_status: "approved",
      approval_method: "parent_pays",
      student_can_pay_alone: false,
    });

    expect(screen.queryByText(/생년월일/)).not.toBeInTheDocument();
  });

  it("학부모가 직접 결제하려고 수락한 주문은 결제 버튼이 그대로다", () => {
    renderModal(vi.fn(), {
      ...ORDER,
      approval_status: "approved",
      approval_method: "parent_pays",
    });

    expect(screen.getByRole("button", { name: "결제" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "동의" }),
    ).not.toBeInTheDocument();
  });
});
