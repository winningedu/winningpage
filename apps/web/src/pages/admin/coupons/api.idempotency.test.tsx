// 쿠폰 등록, 발급, 회수, 사용 취소 요청은 Idempotency-Key 를 싣는다(소유자 결정 B4). 실패한 같은 요청은 같은 키, 성공 뒤에는 새 키다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { post },
}));

import {
  useGrantCoupon,
  useRevokeGrant,
  useSaveCoupon,
  useVoidRedemption,
} from "@/pages/admin/coupons/api";

const keyOf = (call: number): unknown =>
  post.mock.calls[call]?.[1]?.headers?.["Idempotency-Key"];

const fails = () =>
  post.mockReturnValueOnce({ json: () => Promise.reject(new Error("net")) });
const succeeds = () =>
  post.mockReturnValueOnce({ json: () => Promise.resolve({}) });

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => post.mockReset());

const SAVE = {
  code: "WELCOME",
  name: "환영",
} as unknown as Parameters<ReturnType<typeof useSaveCoupon>["mutateAsync"]>[0];

describe.each([
  [
    "useSaveCoupon(등록)",
    () => {
      const { result } = renderHook(() => useSaveCoupon(undefined), {
        wrapper,
      });
      return () => result.current.mutateAsync(SAVE);
    },
  ],
  [
    "useGrantCoupon",
    () => {
      const { result } = renderHook(() => useGrantCoupon("c-1"), { wrapper });
      return () => result.current.mutateAsync("u-1");
    },
  ],
  [
    "useRevokeGrant",
    () => {
      const { result } = renderHook(() => useRevokeGrant("c-1"), { wrapper });
      return () => result.current.mutateAsync({ grantId: 1, reason: "" });
    },
  ],
  [
    "useVoidRedemption",
    () => {
      const { result } = renderHook(() => useVoidRedemption("c-1"), {
        wrapper,
      });
      return () => result.current.mutateAsync({ redemptionId: 1, reason: "" });
    },
  ],
])("%s", (_name, mount) => {
  test("실패한 같은 요청을 다시 보내면 같은 키, 성공한 뒤에는 새 키다", async () => {
    const send = mount();
    fails();
    await expect(send()).rejects.toThrow();
    succeeds();
    await send();
    succeeds();
    await send();
    expect(keyOf(0)).toMatch(/^[0-9a-f-]{36}$/);
    expect(keyOf(1)).toBe(keyOf(0));
    expect(keyOf(2)).not.toBe(keyOf(1));
  });
});
