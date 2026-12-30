// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import EntryGuard from "@/components/premium-entry/EntryGuard";
import { ToastProvider } from "@/context/ToastContext";
import {
  ENTRY_A,
  endedProblem,
  json,
  stubFetch,
  stubLocation,
} from "@/lib/premium-entry/entry.testkit";
import {
  currentEntry,
  endStudentEntry,
  releaseRequests,
  saveEntry,
} from "@/lib/premium-entry/state";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "c1" }, access_token: "t" } },
      }),
    },
  },
}));

let location: ReturnType<typeof stubLocation>;

const guard = () =>
  render(
    <ToastProvider>
      <EntryGuard />
    </ToastProvider>,
  );

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  releaseRequests();
  sessionStorage.clear();
  location = stubLocation();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("EntryGuard", () => {
  test("새로고침 뒤 서버에 진입이 없으면 끝내고 학생 목록으로 보낸다", async () => {
    stubFetch(() => json({ entry: null }));
    saveEntry(ENTRY_A);

    guard();

    await waitFor(() =>
      expect(location.replace).toHaveBeenCalledWith("/teacher/students"),
    );
    expect(currentEntry()).toBeNull();
  });

  test("끝난 까닭은 새 문서에서 한 번만 알린다", () => {
    stubFetch();
    saveEntry(ENTRY_A);
    endStudentEntry();
    releaseRequests();

    guard();
    expect(screen.getByText(/학생 계정 진입이 끝났어요/)).toBeInTheDocument();

    cleanup();
    guard();
    expect(screen.queryByText(/학생 계정 진입이 끝났어요/)).toBeNull();
  });

  test.each([401, 403])(
    "진입 확인이 %i 로 거절되면 남은 진입을 끝낸다",
    async (status) => {
      stubFetch(() => json({}, status));
      saveEntry(ENTRY_A);

      guard();

      await waitFor(() =>
        expect(location.replace).toHaveBeenCalledWith("/teacher/students"),
      );
      expect(currentEntry()).toBeNull();
    },
  );

  test("진입이 끝났다는 코드가 와도 한 번만 끝낸다", async () => {
    stubFetch(endedProblem);
    saveEntry(ENTRY_A);

    guard();

    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    await settle();
    expect(location.replace).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["500", () => json({}, 500)],
    [
      "네트워크 오류",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ])("진입 확인이 %s 이면 그대로 둔다", async (_, respond) => {
    const fetchSpy = stubFetch(respond);
    saveEntry(ENTRY_A);

    guard();

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    await settle();
    expect(location.replace).not.toHaveBeenCalled();
    expect(currentEntry()).toEqual(ENTRY_A);
  });

  test("진입이 없으면 아무 일도 하지 않는다", async () => {
    const fetchSpy = stubFetch(() => json({}, 401));

    guard();
    await settle();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(location.replace).not.toHaveBeenCalled();
  });
});
