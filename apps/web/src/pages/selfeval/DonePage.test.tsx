import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useRef } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { SAMPLE_PAYLOAD } from "@/components/selfeval/report/testFixtures";
import {
  makeActivity,
  makeDetail,
  makeReport,
  makeSections,
  makeVerification,
} from "@/pages/selfeval/testFixtures";

const {
  stepMock,
  shellMock,
  navigateMock,
  detailMock,
  toastMock,
  pdfSaveMock,
  pdfRoots,
  fetchReportMock,
  buildReportMock,
} = vi.hoisted(() => ({
  stepMock: vi.fn(),
  shellMock: vi.fn(),
  navigateMock: vi.fn(),
  detailMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  pdfSaveMock: vi.fn(),
  pdfRoots: [] as (HTMLElement | null)[],
  fetchReportMock: vi.fn(),
  buildReportMock: vi.fn(),
}));

vi.mock("@/components/selfeval/SelfevalShellContext", () => ({
  useSelfevalShell: shellMock,
  useSelfevalScreenStep: stepMock,
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/selfeval/api", () => ({
  fetchSessionDetail: detailMock,
  fetchEntry: vi.fn(),
  fetchReport: fetchReportMock,
  buildReport: buildReportMock,
}));
vi.mock("@/context/SessionContext", () => ({
  useSession: () => ({ userId: "u1" }),
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => toastMock }));
vi.mock("@/lib/report/useReportPdfSave", () => ({
  useReportPdfSave: () => {
    const contentRef = useRef<HTMLDivElement>(null);
    return {
      contentRef,
      isPreparing: false,
      save: () => {
        pdfRoots.push(contentRef.current);
        pdfSaveMock();
      },
    };
  },
}));
vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useNavigate: () => navigateMock,
}));

import { trackEvent } from "@/lib/analytics";
import DonePage from "@/pages/selfeval/DonePage";

function renderPage(state?: unknown) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter
        initialEntries={[{ pathname: "/app/selfeval/s/s1/done", state }]}
      >
        <Routes>
          <Route
            path="/app/selfeval/s/:sessionId/done"
            element={<DonePage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const PLAN = {
  planItemId: "pi1",
  growthApplied: true,
  growthSnapshot: {
    reportId: "g1",
    issuedAt: "2026-10-01T00:00:00Z",
    narrativeTheme: null,
    gradeSubthemes: [],
    stage: null,
    weakAxes: [],
    alignedSignals: [],
    conflictingSignals: [],
    planItems: [
      {
        id: "pi1",
        title: "통계 탐구 설계",
        description: null,
        axis: null,
        category: null,
      },
    ],
  },
};

function completed(
  session: Record<string, unknown> = {},
  verification: ReturnType<typeof makeVerification> | null = makeVerification(),
) {
  const sections = makeSections();
  sections.paragraphs[0]?.sentences.push(
    {
      id: "x2",
      text: "두 번째 문장이에요.",
      evidence: [],
      feeling: false,
      confirmed: false,
    },
    {
      id: "x3",
      text: "세 번째 문장이에요.",
      evidence: [],
      feeling: false,
      confirmed: false,
    },
    {
      id: "x4",
      text: "네 번째 문장이에요.",
      evidence: [],
      feeling: false,
      confirmed: false,
    },
  );
  const final = makeReport(sections, { score: 82 });
  return makeDetail({
    session: {
      status: "completed",
      currentStep: 6,
      completedAt: "2026-10-02T03:00:00Z",
      ...session,
    },
    activities: [makeActivity("core"), makeActivity("support")],
    reports: {
      final,
      verification:
        verification === null
          ? null
          : makeReport(verification, { id: "v1", score: 82 }),
    },
    current: final,
  });
}

const readyReport = {
  kind: "ok",
  data: {
    ok: true,
    report: {
      sessionId: "s1",
      finalRevision: 1,
      status: "ready",
      attempts: 1,
      builtAt: "2026-11-10T00:00:00Z",
      payload: SAMPLE_PAYLOAD,
    },
  },
};
const reportNotFound = {
  kind: "error",
  status: 404,
  code: "REPORT_NOT_FOUND",
  message: "none",
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchReportMock.mockResolvedValue(readyReport);
  pdfRoots.length = 0;
  shellMock.mockReturnValue({
    refetchEntry: vi.fn(),
    studentName: "김하나",
    timeZone: "Asia/Seoul",
  });
});

describe("DonePage", () => {
  test("6단계로 알리고 머리말과 저장 카드를 보인다", async () => {
    detailMock.mockResolvedValue(completed());
    renderPage();
    expect(stepMock).toHaveBeenCalledWith(6);
    expect(
      await screen.findByRole("heading", { name: "최종본을 저장했습니다" }),
    ).toBeTruthy();
    expect(
      await screen.findByText(
        "활동 기록 저장소에 7항목(주제, 개념, 방법, 결과, 한계, 수치, 자료명)으로 저장했습니다",
      ),
    ).toBeTruthy();
  });

  test("본문 문단 전체가 순서대로 렌더된다", async () => {
    detailMock.mockResolvedValue(completed());
    renderPage();
    expect(await screen.findAllByText("수학 자기평가서")).toHaveLength(2);
    expect(screen.getByText("잠금")).toBeTruthy();
    const body = screen.getByLabelText("최종 본문");
    const paragraphs = Array.from(body.querySelectorAll("p")).map(
      (p) => p.textContent,
    );
    expect(paragraphs).toEqual([
      "배차표 자료를 비교했어요. 두 번째 문장이에요. 세 번째 문장이에요. 네 번째 문장이에요.",
      "뿌듯했어요.",
    ]);
  });

  test("4문장 이상이어도 잘리지 않는다", async () => {
    detailMock.mockResolvedValue(completed());
    renderPage();
    const body = await screen.findByLabelText("최종 본문");
    expect(body.textContent).toContain("네 번째 문장이에요.");
    expect(body.textContent).toContain("뿌듯했어요.");
  });

  test("우측 요약에 점수, 제출 가능, 저장일, 글자 수, 활동 수를 보인다", async () => {
    detailMock.mockResolvedValue(completed());
    renderPage();
    const panel = await screen.findByRole("complementary", {
      name: "검증 요약",
    });
    expect(within(panel).getByText("82 / 100")).toBeTruthy();
    expect(within(panel).getByText("제출 가능")).toBeTruthy();
    expect(within(panel).getByText("저장일 2026.10.02")).toBeTruthy();
    expect(within(panel).getByText("공백 포함 510자")).toBeTruthy();
    expect(within(panel).getByText("사용한 활동 2건")).toBeTruthy();
  });

  test("필수 수정이 남은 채 저장한 최종본은 제출 가능으로 보이지 않고 남은 건수를 보인다", async () => {
    detailMock.mockResolvedValue(
      completed(
        {},
        makeVerification({
          submittable: false,
          mandatoryFixes: [
            { key: "cliche", message: "상투어 밀도가 높아요", detail: null },
          ],
        }),
      ),
    );
    renderPage();
    const panel = await screen.findByRole("complementary", {
      name: "검증 요약",
    });
    expect(within(panel).queryByText("제출 가능")).toBeNull();
    expect(within(panel).getByText("필수 수정 1건 남음")).toBeTruthy();
  });

  test("검증 결과를 읽을 수 없으면 제출 여부를 보이지 않는다", async () => {
    detailMock.mockResolvedValue(completed({}, null));
    renderPage();
    const panel = await screen.findByRole("complementary", {
      name: "검증 요약",
    });
    expect(within(panel).queryByText("제출 가능")).toBeNull();
    expect(within(panel).getByText("사용한 활동 2건")).toBeTruthy();
  });

  test("문항 없이 만든 세션은 요약에 문항 미입력을 보인다", async () => {
    detailMock.mockResolvedValue(completed({ schoolPrompt: null }));
    renderPage();
    const panel = await screen.findByRole("complementary", {
      name: "검증 요약",
    });
    expect(within(panel).getByText("문항 미입력")).toBeTruthy();
  });

  test("문항이 있으면 문항 미입력을 보이지 않는다", async () => {
    detailMock.mockResolvedValue(completed());
    renderPage();
    await screen.findByRole("complementary", { name: "검증 요약" });
    expect(screen.queryByText("문항 미입력")).toBeNull();
  });

  test("회신 sent 는 과제를 완료로 보냈다고 알린다", async () => {
    detailMock.mockResolvedValue(completed(PLAN));
    renderPage({ reply: { status: "sent" } });
    expect(
      await screen.findByText(
        "성장설계 실행계획의 '통계 탐구 설계' 를 완료로 보냈습니다",
      ),
    ).toBeTruthy();
  });

  test("회신 failed 는 파란 안내 카드를 보인다", async () => {
    detailMock.mockResolvedValue(completed(PLAN));
    renderPage({ reply: { status: "failed" } });
    expect(
      await screen.findByText(
        "자기평가서는 저장했어요. 성장설계 회신은 실패했어요. 다음에 들어오면 자동으로 다시 보내요",
      ),
    ).toBeTruthy();
  });

  test("회신 skipped 는 과제가 있었을 때만 완료로 보내지 않았다고 알린다", async () => {
    detailMock.mockResolvedValue(completed(PLAN));
    const view = renderPage({ reply: { status: "skipped" } });
    expect(
      await screen.findByText("과제는 완료로 보내지 않았어요"),
    ).toBeTruthy();
    view.unmount();
    detailMock.mockResolvedValue(completed());
    renderPage({ reply: { status: "skipped" } });
    await screen.findAllByText("수학 자기평가서");
    expect(screen.queryByText("과제는 완료로 보내지 않았어요")).toBeNull();
  });

  test("이동 상태 없이 들어와도 replyPending 이 있으면 회신 실패로 본다", async () => {
    detailMock.mockResolvedValue(
      completed({
        ...PLAN,
        replyPending: {
          itemId: "pi1",
          refId: "r",
          failedAt: "t",
          lastError: "e",
        },
      }),
    );
    renderPage();
    expect(await screen.findByText(/성장설계 회신은 실패했어요/)).toBeTruthy();
  });

  test("보관함으로는 보관함 화면으로 이동한다", async () => {
    detailMock.mockResolvedValue(completed());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "보관함으로" }));
    expect(navigateMock).toHaveBeenCalledWith("/app/selfeval/archive");
  });

  test("전체 복사는 최종본 전체를 클립보드에 넣는다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    detailMock.mockResolvedValue(completed());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "전체 복사" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "배차표 자료를 비교했어요. 두 번째 문장이에요. 세 번째 문장이에요. 네 번째 문장이에요.\n\n뿌듯했어요.",
      ),
    );
    expect(toastMock.success).toHaveBeenCalledWith("복사했어요");
    expect(trackEvent).toHaveBeenCalledWith("report_export", {
      service: "selfeval",
      method: "copy",
    });
  });

  test("아직 저장하지 않은 세션은 저장 안내와 검증 화면 이동만 보인다", async () => {
    detailMock.mockResolvedValue(makeDetail({ session: { currentStep: 5 } }));
    renderPage();
    expect(
      await screen.findByText("아직 최종본으로 저장하지 않았어요"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "검증 화면으로" }));
    expect(navigateMock).toHaveBeenCalledWith("/app/selfeval/s/s1/verify");
  });

  test("저장 완료 화면에는 PDF 저장 버튼이 있고 미저장 세션에는 없다", async () => {
    detailMock.mockResolvedValue(completed());
    const view = renderPage();
    expect(
      await screen.findByRole("button", { name: "PDF 저장" }),
    ).toBeTruthy();
    view.unmount();
    detailMock.mockResolvedValue(makeDetail({ session: { currentStep: 5 } }));
    renderPage();
    await screen.findByText("아직 최종본으로 저장하지 않았어요");
    expect(screen.queryByRole("button", { name: "PDF 저장" })).toBeNull();
  });

  test("PDF 저장은 표지로 시작하고 최종 본문만 담은 요소를 인쇄한다", async () => {
    detailMock.mockResolvedValue(completed({ gradeLabel: "고2" }));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "PDF 저장" }));
    expect(pdfSaveMock).toHaveBeenCalledTimes(1);
    const root = pdfRoots[0] as HTMLElement;
    const first = root.firstElementChild as HTMLElement;
    expect(first.getAttribute("aria-label")).toMatch(/리포트 표지/);
    expect(within(first).getByRole("heading", { level: 1 }).textContent).toBe(
      "수학 자기평가서",
    );
    expect(first.textContent).toContain("김하나");
    expect(first.textContent).toContain("고등학교 2학년");
    expect(first.textContent).toContain("2026. 10. 02");
    expect(root.textContent).toContain("네 번째 문장이에요.");
    expect(within(root).queryByText("검증 요약")).toBeNull();
    expect(root.textContent).not.toContain("제출 가능");
  });

  test("리포트가 준비돼 있으면 만들지 않고 리포트 보기로 리포트 화면을 연다", async () => {
    detailMock.mockResolvedValue(completed());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "리포트 보기" }));
    expect(navigateMock).toHaveBeenCalledWith("/app/selfeval/s/s1/report");
    expect(buildReportMock).not.toHaveBeenCalled();
  });

  test("리포트가 없으면 최종 저장 직후 자동으로 한 번 만들고 진행 중을 알린다", async () => {
    fetchReportMock.mockResolvedValue(reportNotFound);
    let release: (v: unknown) => void = () => {};
    buildReportMock.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    detailMock.mockResolvedValue(completed());
    renderPage();
    expect(await screen.findByText("리포트를 만드는 중이에요")).toBeTruthy();
    await waitFor(() => expect(buildReportMock).toHaveBeenCalledTimes(1));
    expect(buildReportMock).toHaveBeenCalledWith("s1");
    release(readyReport);
    expect(
      await screen.findByRole("button", { name: "리포트 보기" }),
    ).toBeTruthy();
    expect(buildReportMock).toHaveBeenCalledTimes(1);
  });

  test("리포트 만들기가 실패해도 최종 본문은 그대로 보이고 다시 만들기를 제공한다", async () => {
    fetchReportMock.mockResolvedValue(reportNotFound);
    buildReportMock.mockResolvedValueOnce({
      kind: "error",
      status: 500,
      code: "REPORT_FAILED",
      message: "fail",
    });
    detailMock.mockResolvedValue(completed());
    renderPage();
    expect(
      await screen.findByText(
        "리포트를 만들지 못했어요. 최종 저장은 그대로예요.",
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText("최종 본문").textContent).toContain(
      "네 번째 문장이에요.",
    );
    buildReportMock.mockResolvedValueOnce(readyReport);
    fireEvent.click(screen.getByRole("button", { name: "다시 만들기" }));
    expect(
      await screen.findByRole("button", { name: "리포트 보기" }),
    ).toBeTruthy();
    expect(buildReportMock).toHaveBeenCalledTimes(2);
  });

  test("최종 저장 전 세션에서는 리포트를 부르지 않는다", async () => {
    detailMock.mockResolvedValue(
      makeDetail({ session: { status: "in_progress" } }),
    );
    renderPage();
    await screen.findByText("아직 최종본으로 저장하지 않았어요");
    expect(fetchReportMock).not.toHaveBeenCalled();
    expect(buildReportMock).not.toHaveBeenCalled();
  });
});
