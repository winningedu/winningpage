// @vitest-environment jsdom
// 진입 중 학생 화면: 허용 목록 밖의 학생 본인 라우트를 부르지 않는다.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useGradeLock } from "@/components/enrollment/useGradeLock";
import {
  ENTRY_A,
  stubFetch,
  stubLocation,
} from "@/lib/premium-entry/entry.testkit";
import { releaseRequests, saveEntry } from "@/lib/premium-entry/state";
import { markProgramEntry } from "@/lib/programEntry";
import {
  fetchStudentName,
  saveStudentProfile,
} from "@/lib/student-profile/api";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "c1" }, access_token: "t" } },
      }),
    },
  },
}));

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: new QueryClient() }, children);

beforeEach(() => {
  releaseRequests();
  sessionStorage.clear();
  stubLocation();
  saveEntry(ENTRY_A);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("진입 중의 학생 정보", () => {
  test("이름은 시작 응답의 것을 쓰고 컨설턴트의 이름을 읽지 않는다", async () => {
    const fetchSpy = stubFetch();

    await expect(fetchStudentName()).resolves.toBe(ENTRY_A.studentName);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("공용 프로필을 저장하지 않고 다음 단계로 넘어간다", async () => {
    const fetchSpy = stubFetch();

    await expect(
      saveStudentProfile({ grade: "고2", semester: 1 }),
    ).resolves.toEqual({ ok: true });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("이용 시작 기록을 남기지 않는다", async () => {
    const fetchSpy = stubFetch();

    markProgramEntry("suhaeng");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("학년 칸은 채워져 있으면 잠그고 학적을 읽지 않는다", async () => {
    const fetchSpy = stubFetch();

    const filled = renderHook(() => useGradeLock("고2"), { wrapper });
    const empty = renderHook(() => useGradeLock(""), { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(filled.result.current).toBe(true);
    expect(empty.result.current).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
