import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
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
import { useParentCreateEnrollment } from "@/pages/checkout/api";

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
