import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { trackEvent } from "@/lib/analytics";

const mocks = vi.hoisted(() => ({ post: vi.fn(), hasSession: vi.fn() }));

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  hasSession: () => mocks.hasSession(),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));
vi.mock("@/lib/cart", () => ({ clearCart: vi.fn() }));
vi.mock("@/lib/queryClient", () => ({
  queryClient: { invalidateQueries: vi.fn() },
}));

import { usePaymentConfirmation } from "@/hooks/usePaymentConfirmation";
import { ApiError } from "@/lib/http/client";

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  );
}

function respond(body: Record<string, unknown>) {
  mocks.post.mockResolvedValue({ access: {}, ...body });
}

function confirm(orderId = "o1") {
  return renderHook(
    () => usePaymentConfirmation({ paymentKey: "pk", orderId, amount: "1000" }),
    { wrapper },
  );
}

const keyOf = (call: number) => {
  const init = mocks.post.mock.calls[call]?.[1] as {
    headers: Record<string, string>;
  };
  return init.headers["Idempotency-Key"];
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.post.mockReset();
  mocks.hasSession.mockReset();
  mocks.hasSession.mockResolvedValue(true);
});

describe("usePaymentConfirmation 결제 완료 이벤트", () => {
  it.each([
    ["카드", "card"],
    ["간편결제", "easy_pay"],
    ["계좌이체", "transfer"],
    ["휴대폰", "other"],
  ])(
    "승인(DONE)된 %s 결제는 payment_complete를 %s로 보낸다",
    async (tossMethod, method) => {
      respond({ status: "DONE", method: tossMethod });
      const { result } = confirm();

      await waitFor(() => expect(result.current.status).toBe("done"));
      expect(trackEvent).toHaveBeenCalledTimes(1);
      expect(trackEvent).toHaveBeenCalledWith("payment_complete", { method });
    },
  );

  it("가상계좌 입금 대기(WAITING_FOR_DEPOSIT)는 완료로 세지 않는다", async () => {
    respond({ status: "WAITING_FOR_DEPOSIT", method: "가상계좌" });
    const { result } = confirm();

    await waitFor(() => expect(result.current.status).toBe("done"));
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("승인이 실패하면 보내지 않는다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 502,
        code: "TOSS_CONFIRM_FAILED",
        detail: "거절",
      }),
    );
    const { result } = confirm();

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(trackEvent).not.toHaveBeenCalled();
  });
});

describe("usePaymentConfirmation 서버 호출", () => {
  it("결제 파라미터와 Idempotency-Key 를 싣고 토스 승인 대기(약 120초)보다 긴 타임아웃으로 보낸다", async () => {
    respond({ status: "DONE", method: "카드" });
    const { result } = confirm();

    await waitFor(() => expect(result.current.status).toBe("done"));
    expect(mocks.post).toHaveBeenCalledWith(
      "confirm-payment",
      expect.objectContaining({
        json: { paymentKey: "pk", orderId: "o1", amount: "1000" },
        headers: { "Idempotency-Key": expect.any(String) },
        timeout: 130_000,
      }),
    );
  });

  it("서버가 준 오류 문구를 그대로 보이고 error 상태가 된다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 400,
        code: "AMOUNT_MISMATCH",
        detail: "결제 금액이 주문과 일치하지 않습니다.",
      }),
    );
    const { result } = confirm();

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.errorMsg).toBe(
      "결제 금액이 주문과 일치하지 않습니다.",
    );
  });

  it("성공한 뒤의 새 승인은 새 키를 쓴다", async () => {
    respond({ status: "DONE", method: "카드" });
    const first = confirm("same");
    await waitFor(() => expect(first.result.current.status).toBe("done"));
    const second = confirm("same");
    await waitFor(() => expect(second.result.current.status).toBe("done"));

    expect(keyOf(1)).not.toBe(keyOf(0));
  });

  it("응답을 못 받은 재전송(네트워크, 타임아웃)은 같은 키를 쓴다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: null, code: "TIMEOUT", detail: "시간 초과" }),
    );
    const first = confirm("net");
    await waitFor(() => expect(first.result.current.status).toBe("error"));
    const second = confirm("net");
    await waitFor(() => expect(second.result.current.status).toBe("error"));

    expect(keyOf(1)).toBe(keyOf(0));
  });

  it("5xx 응답을 받은 뒤 사용자가 다시 시도하면 새 키를 쓴다(토스 이미 처리됨 복구가 다시 돈다)", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 502,
        code: "PAYMENT_CHECK_FAILED",
        detail: "확인 중 문제",
      }),
    );
    const first = confirm("five");
    await waitFor(() => expect(first.result.current.status).toBe("error"));
    const second = confirm("five");
    await waitFor(() => expect(second.result.current.status).toBe("error"));

    expect(keyOf(1)).not.toBe(keyOf(0));
  });
});

describe("usePaymentConfirmation 로그인 필요", () => {
  it("승인이 401 UNAUTHENTICATED 면 login_required 가 된다(오류 문구 없이 로그인으로 보낸다)", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 401,
        code: "UNAUTHENTICATED",
        detail: "로그인이 필요합니다.",
      }),
    );
    const { result } = confirm("noauth");

    await waitFor(() => expect(result.current.status).toBe("login_required"));
  });

  it("세션이 없으면 승인 요청을 보내지 않고 login_required 가 된다", async () => {
    mocks.hasSession.mockResolvedValue(false);
    const { result } = confirm("nosession");

    await waitFor(() => expect(result.current.status).toBe("login_required"));
    expect(mocks.post).not.toHaveBeenCalled();
  });
});
