import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";
import {
  useParentCreateEnrollment,
  useParentPurchase,
  usePurchaseCoupons,
} from "@/pages/checkout/api";

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  );
}

const keyOf = (call: number) => {
  const init = mocks.post.mock.calls[call]?.[1] as {
    headers: Record<string, string>;
  };
  return init.headers["Idempotency-Key"];
};

async function send(
  body: Parameters<
    ReturnType<typeof useParentCreateEnrollment>["mutateAsync"]
  >[0],
) {
  const { result } = renderHook(() => useParentCreateEnrollment(), { wrapper });
  await result.current.mutateAsync(body).catch(() => undefined);
}

beforeEach(() => {
  mocks.post.mockReset();
  mocks.get.mockReset();
});

describe("useParentCreateEnrollment Idempotency-Key", () => {
  it("5xx 응답을 받은 뒤 다시 보내면 새 키를 쓴다(서버가 5xx 를 저장해 같은 키에 되돌려 준다)", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL", detail: "서버 오류" }),
    );
    await send({ originalOrderId: "o1", productIds: ["p1"] });
    await send({ originalOrderId: "o1", productIds: ["p1"] });

    expect(keyOf(1)).not.toBe(keyOf(0));
  });

  it("응답을 못 받은 재전송(네트워크, 타임아웃)은 같은 키를 쓴다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: null, code: "TIMEOUT", detail: "시간 초과" }),
    );
    await send({ originalOrderId: "o1", productIds: ["p1"] });
    await send({ originalOrderId: "o1", productIds: ["p1"] });

    expect(keyOf(1)).toBe(keyOf(0));
  });

  it("성공한 뒤의 같은 요청은 새 키를 쓴다", async () => {
    mocks.post.mockResolvedValue({ items: [] });
    await send({ originalOrderId: "o1", productIds: ["p1"] });
    await send({ originalOrderId: "o1", productIds: ["p1"] });

    expect(keyOf(1)).not.toBe(keyOf(0));
  });
});

describe("useParentPurchase", () => {
  const body = { userId: "u1", items: [{ id: "p1" }] };
  const created = {
    orderId: "o1",
    orderName: "진단",
    listAmount: 1000,
    discountAmount: 0,
    amount: 1000,
  };

  async function purchase() {
    const { result } = renderHook(() => useParentPurchase(), { wrapper });
    return result.current.mutateAsync(body).catch((error) => error);
  }

  it("checkout/parent-purchase 로 보내고 응답을 계약대로 읽는다", async () => {
    mocks.post.mockResolvedValue(created);

    expect(await purchase()).toEqual(created);
    expect(mocks.post.mock.calls[0]?.[0]).toBe("checkout/parent-purchase");
    expect(keyOf(0)).toBeTruthy();
  });

  it("응답을 못 받은 재전송은 같은 키, 서버 응답을 받은 뒤에는 새 키를 쓴다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: null, code: "TIMEOUT", detail: "시간 초과" }),
    );
    await purchase();
    await purchase();
    expect(keyOf(1)).toBe(keyOf(0));

    mocks.post.mockRejectedValue(
      new ApiError({ status: 409, code: "CHILD_NOT_LINKED", detail: "x" }),
    );
    await purchase();
    await purchase();
    expect(keyOf(3)).not.toBe(keyOf(2));
  });
});

describe("usePurchaseCoupons", () => {
  it("주문 없이 합계와 자녀 id 로 쓸 수 있는 쿠폰을 읽는다", async () => {
    mocks.get.mockResolvedValue({ items: [], stackable: {} });
    const { result } = renderHook(
      () =>
        usePurchaseCoupons({ subtotal: 5000, studentProfileId: "c1" }, true),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const [path, init] = mocks.get.mock.calls[0] as [
      string,
      { searchParams: Record<string, unknown> },
    ];
    expect(path).toBe("checkout/usable-coupons");
    expect(init.searchParams).toEqual({
      subtotal: 5000,
      studentProfileId: "c1",
    });
  });

  it("enabled 가 false 면 읽지 않는다", () => {
    renderHook(
      () =>
        usePurchaseCoupons({ subtotal: 5000, studentProfileId: "c1" }, false),
      { wrapper },
    );
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
