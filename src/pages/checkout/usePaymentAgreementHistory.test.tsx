import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";
import { usePaymentAgreementHistory } from "@/pages/checkout/usePaymentAgreementHistory";

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {children}
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("usePaymentAgreementHistory", () => {
  it("읽는 동안은 null 이고, 3문서에 모두 동의한 이력이 있으면 true 다", async () => {
    mocks.get.mockResolvedValue({ agreed: true });

    const { result } = renderHook(() => usePaymentAgreementHistory(), {
      wrapper,
    });

    expect(result.current[0]).toBeNull();
    await waitFor(() => expect(result.current[0]).toBe(true));
    expect(mocks.get).toHaveBeenCalledWith(
      "checkout/payment-agreement",
      expect.anything(),
    );
  });

  it("동의 이력이 없으면 false 다", async () => {
    mocks.get.mockResolvedValue({ agreed: false });

    const { result } = renderHook(() => usePaymentAgreementHistory(), {
      wrapper,
    });

    await waitFor(() => expect(result.current[0]).toBe(false));
  });

  it("읽기가 실패하면 false 로 두어 동의를 다시 받는다", async () => {
    mocks.get.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "x" }),
    );

    const { result } = renderHook(() => usePaymentAgreementHistory(), {
      wrapper,
    });

    await waitFor(() => expect(result.current[0]).toBe(false));
  });

  it("동의를 기록한 뒤에는 setPaymentAgreed(true) 로 true 가 된다", async () => {
    mocks.get.mockResolvedValue({ agreed: false });
    const { result } = renderHook(() => usePaymentAgreementHistory(), {
      wrapper,
    });
    await waitFor(() => expect(result.current[0]).toBe(false));

    act(() => result.current[1](true));

    expect(result.current[0]).toBe(true);
  });
});
