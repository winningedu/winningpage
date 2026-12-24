// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import EntryGuard from "@/components/premium-entry/EntryGuard";
import { ToastProvider } from "@/context/ToastContext";
import {
  ENTRY_A,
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
});
