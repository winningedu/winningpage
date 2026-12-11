import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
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
  default: (props: { value: unknown }) => (
    <div data-testid="form">{JSON.stringify(props.value)}</div>
  ),
}));

import { queryClient } from "@/lib/queryClient";
import PerformanceChatPage from "@/pages/performance/PerformanceChatPage";

function renderPage() {
  return render(
    <QueryClientProvider client={queryClient}>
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
  queryClient.clear();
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

describe("PerformanceChatPage 제출폼 재료 조회 상태", () => {
  it("서버가 준 이어 쓸 초안을 폼 값으로 채운다", async () => {
    mocks.fetchSubmissionForm.mockResolvedValue({
      schema: { fields: [] },
      submission: { fields: { essay: "서버 초안" } },
    });
    renderPage();
    expect(await screen.findByTestId("form")).toHaveTextContent("서버 초안");
    expect(mocks.fetchSubmissionForm).toHaveBeenCalledWith({
      sessionId: "s1",
    });
  });

  it("조회가 실패해 메시지가 없으면 기본 안내 문구를 보인다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.fetchSubmissionForm.mockRejectedValueOnce({ code: "X" });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(/.+/);
    errorSpy.mockRestore();
  });

  it("창에 다시 초점이 와도 제출폼을 다시 조회하지 않는다", async () => {
    mocks.fetchSubmissionForm.mockResolvedValue({
      schema: { fields: [] },
      submission: null,
    });
    renderPage();
    await screen.findByTestId("form");

    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(mocks.fetchSubmissionForm).toHaveBeenCalledTimes(1);
  });

  it("조회 결과를 세션 id 로 나눈 쿼리 키로 보관한다", async () => {
    const payload = { schema: { fields: [] }, submission: null };
    mocks.fetchSubmissionForm.mockResolvedValue(payload);
    renderPage();
    await screen.findByTestId("form");
    expect(
      queryClient.getQueryData(["performance", "submission-form", "s1"]),
    ).toEqual(payload);
  });
});
