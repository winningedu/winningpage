import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

import { useSignupEnabled } from "@/hooks/useSignupEnabled";

function Wrapper({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const respond = (value: unknown) =>
  mocks.get.mockReturnValue({
    json: async (schema: { parse: (v: unknown) => unknown }) =>
      schema.parse({ value }),
  });

beforeEach(() => mocks.get.mockReset());

describe("useSignupEnabled", () => {
  test("읽는 동안은 null 이고 값이 도착하면 그 값이다", async () => {
    respond(true);
    const { result } = renderHook(() => useSignupEnabled(), {
      wrapper: Wrapper,
    });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe(true));
  });

  test("false 도 그대로 돌려준다", async () => {
    respond(false);
    const { result } = renderHook(() => useSignupEnabled(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current).toBe(false));
  });
});
