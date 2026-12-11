import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchSessionDetail: vi.fn(),
  requestDesignReport: vi.fn(),
  fetchSubmissionForm: vi.fn(),
  bootstrap: vi.fn(),
  setQuotaBannerVisible: vi.fn(),
  session: { value: { access_token: "token-1" } as { access_token: string } },
  userId: { value: "u1" },
}));

vi.mock("@/context/SessionContext", () => ({
  useSession: () => ({
    session: mocks.session.value,
    quotaRemaining: null,
    userId: mocks.userId.value,
  }),
}));
vi.mock("@/context/PerformanceShellContext", () => ({
  usePerformanceShell: () => ({
    setStepStates: vi.fn(),
    setQuotaBannerVisible: mocks.setQuotaBannerVisible,
    setSessionGradeLabel: vi.fn(),
  }),
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/lib/performance/session", () => ({
  fetchSessionDetail: mocks.fetchSessionDetail,
}));
vi.mock("@/lib/performance/designReport", () => ({
  requestDesignReport: mocks.requestDesignReport,
}));
vi.mock("@/lib/performance/submission", () => ({
  fetchSubmissionForm: mocks.fetchSubmissionForm,
  saveSubmission: vi.fn(),
}));
vi.mock("@/lib/queryClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/queryClient")>()),
  performanceBootstrapQueryOptions: (userId: string | null) => ({
    queryKey: ["performance", "bootstrap", userId],
    queryFn: mocks.bootstrap,
  }),
}));
vi.mock("@/components/performance/step4/DesignReportModal", () => ({
  default: () => null,
}));
vi.mock("@/components/performance/step5/SubmissionForm", () => ({
  default: () => <div>제출폼 본문</div>,
}));

import PerformanceChatPage from "@/pages/performance/PerformanceChatPage";

const client = new QueryClient();

function renderPage() {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/app/performance/s1"]}>
        <Routes>
          <Route
            path="/app/performance/:sessionId"
            element={<PerformanceChatPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  client.clear();
  mocks.session.value = { access_token: "token-1" };
  mocks.userId.value = "u1";
  mocks.bootstrap.mockResolvedValue({
    profile: { name: "김민준", schoolType: null },
    lastSession: null,
    latestDraft: null,
  });
  mocks.fetchSessionDetail.mockResolvedValue({
    session: {
      id: "s1",
      status: "active",
      currentStep: 4,
      completedSteps: [],
      gradeLabel: "고2",
      guideInputMode: "upload",
      selectedTopicId: "t1",
      selectedTopicTitle: "기후 변화 탐구",
    },
  });
  mocks.requestDesignReport.mockResolvedValue({ sections: [] });
});
afterEach(() => {
  cleanup();
  for (const fn of Object.values(mocks)) {
    if (typeof fn === "function" && "mockReset" in fn) fn.mockReset();
  }
});

describe("PerformanceChatPage 제출폼 재료 조회", () => {
  it("조회가 실패하면 오류 문구를 보이고, 다시 불러오는 동안 지우고, 성공하면 폼을 보인다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.fetchSubmissionForm.mockRejectedValueOnce({
      userMessage: "제출폼을 불러오지 못했어요.",
      code: "X",
    });
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "제출폼을 불러오지 못했어요.",
    );

    let release: (value: unknown) => void = () => {};
    mocks.fetchSubmissionForm.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "제출폼 다시 불러오기" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );

    release({ schema: { fields: [] }, submission: null });
    expect(await screen.findByText("제출폼 본문")).toBeInTheDocument();
    errorSpy.mockRestore();
  });
});

describe("PerformanceChatPage 최초 정보 조회", () => {
  it("계정이 바뀌면 최초 정보를 다시 조회하는 동안 불러오는 중 화면을 보인다", async () => {
    mocks.fetchSubmissionForm.mockResolvedValue({
      schema: { fields: [] },
      submission: null,
    });
    const view = renderPage();
    expect(screen.getByText("정보를 불러오는 중입니다.")).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(
        screen.queryByText("정보를 불러오는 중입니다."),
      ).not.toBeInTheDocument(),
    );

    let release: (value: unknown) => void = () => {};
    mocks.bootstrap.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );
    mocks.userId.value = "u2";
    view.rerender(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/app/performance/s1"]}>
          <Routes>
            <Route
              path="/app/performance/:sessionId"
              element={<PerformanceChatPage />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText("정보를 불러오는 중입니다.")).toBeInTheDocument();

    release({
      profile: { name: "이서연", schoolType: null },
      lastSession: null,
      latestDraft: null,
    });
    await vi.waitFor(() =>
      expect(
        screen.queryByText("정보를 불러오는 중입니다."),
      ).not.toBeInTheDocument(),
    );
  });
});
