import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn() }));

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/performance/reports", () => ({
  fetchSavedReportsList: mocks.list,
  fetchSavedReportDetail: mocks.detail,
}));
vi.mock("@/context/SessionContext", () => ({
  useSession: () => ({ session: { access_token: "token" }, userId: "u1" }),
}));

import { ToastProvider } from "@/context/ToastContext";
import PerformanceReportsPage from "@/pages/performance/PerformanceReportsPage";

function renderAt(path: string) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["performance", "bootstrap", "u1"], {
    profile: { name: "김민준", schoolType: null },
    lastSession: null,
    latestDraft: null,
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Link to="/app/performance/reports/s2">go-s2</Link>
          <Routes>
            <Route
              path="/app/performance/reports"
              element={<PerformanceReportsPage />}
            />
            <Route
              path="/app/performance/reports/:sessionId"
              element={<PerformanceReportsPage />}
            />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function detailFor(sessionId: string) {
  return {
    session: { sessionId, topicTitle: `주제 ${sessionId}`, gradeLabel: "고2" },
    design: null,
    evaluation: null,
    final: null,
  };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  mocks.list.mockReset();
  mocks.detail.mockReset();
  vi.restoreAllMocks();
});

describe("PerformanceReportsPage 목록 조회 상태", () => {
  it("조회 중에는 불러오는 중 문구를, 실패하면 오류 문구를 보인다", async () => {
    let fail: (reason: unknown) => void = () => {};
    mocks.list.mockImplementation(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    renderAt("/app/performance/reports");
    expect(await screen.findByText("불러오는 중…")).toBeInTheDocument();

    fail({ userMessage: "목록 실패 안내" });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "목록 실패 안내",
    );
    expect(screen.queryByText("불러오는 중…")).not.toBeInTheDocument();
  });

  it("저장된 리포트가 없으면 빈 상태를 보인다", async () => {
    mocks.list.mockResolvedValue({ items: [], nextCursor: null });
    renderAt("/app/performance/reports");
    expect(
      await screen.findByText("아직 저장된 리포트가 없어요"),
    ).toBeInTheDocument();
  });
});

describe("PerformanceReportsPage 상세 조회 상태", () => {
  it("조회가 실패하면 오류 문구를 보인다", async () => {
    mocks.detail.mockRejectedValue({ userMessage: "상세 실패 안내" });
    renderAt("/app/performance/reports/s1");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "상세 실패 안내",
    );
  });

  it("다른 세션으로 이동하면 이전 오류를 지우고 불러오는 중을 거쳐 새 상세를 보인다", async () => {
    mocks.detail.mockRejectedValueOnce({ userMessage: "첫 상세 실패" });
    renderAt("/app/performance/reports/s1");
    expect(await screen.findByRole("alert")).toHaveTextContent("첫 상세 실패");

    let release: (value: unknown) => void = () => {};
    mocks.detail.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );
    fireEvent.click(screen.getByText("go-s2"));
    expect(await screen.findByText("불러오는 중…")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.detail).toHaveBeenLastCalledWith({ sessionId: "s2" });

    release(detailFor("s2"));
    await vi.waitFor(() =>
      expect(screen.queryByText("불러오는 중…")).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
