// 학습진단 진입 판정, 이용 소진, 제출을 react-query 뮤테이션으로 감싼 훅: 인자를 그대로 넘기고 함수가 준 결과를 그대로 돌려준다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  consume: vi.fn(),
  submit: vi.fn(),
}));

vi.mock("@/lib/diagnosisAccess", () => ({
  checkDiagnosisAccess: mocks.check,
  consumeDiagnosisAttempt: mocks.consume,
}));
vi.mock("@/lib/diagnosisSubmitApi", () => ({
  submitDiagnosisV3: mocks.submit,
}));

import {
  useCheckDiagnosisAccess,
  useConsumeDiagnosisAttempt,
  useSubmitDiagnosisV3,
} from "@/lib/diagnosisHooks";

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  mocks.check.mockReset();
  mocks.consume.mockReset();
  mocks.submit.mockReset();
});

describe("학습진단 뮤테이션 훅", () => {
  it("진입 판정은 판정 결과를 그대로 돌려준다", async () => {
    mocks.check.mockResolvedValue({ allowed: true, checkFailed: false });
    const { result } = renderHook(() => useCheckDiagnosisAccess(), { wrapper });

    await expect(result.current.mutateAsync()).resolves.toEqual({
      allowed: true,
      checkFailed: false,
    });
  });

  it("이용 소진은 attemptId 를 그대로 넘긴다", async () => {
    mocks.consume.mockResolvedValue({
      outcome: "proceed",
      status: "free_used",
    });
    const { result } = renderHook(() => useConsumeDiagnosisAttempt(), {
      wrapper,
    });

    await expect(result.current.mutateAsync("attempt-1")).resolves.toEqual({
      outcome: "proceed",
      status: "free_used",
    });
    expect(mocks.consume).toHaveBeenCalledWith("attempt-1");
  });

  it("제출은 입력을 그대로 넘기고 결과 유니온을 돌려준다", async () => {
    mocks.submit.mockResolvedValue({ ok: false, reason: "no-session" });
    const { result } = renderHook(() => useSubmitDiagnosisV3(), { wrapper });
    const input = { attemptId: "attempt-1", answers: { q1: "a" } };

    await expect(result.current.mutateAsync(input)).resolves.toEqual({
      ok: false,
      reason: "no-session",
    });
    expect(mocks.submit).toHaveBeenCalledWith(input);
  });
});
