// W9b 리포트 보기 전용. 서비스마다 학생이 보는 리포트 컴포넌트로 그리고, 워터마크는 깔고, 저장과 인쇄 같은 동작 버튼은 두지 않는다.

import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { scoreDiagnosisV3 } from "@winning/core/diagnosis-v3/index.js";
import {
  CALC_EXAMPLE_CONTEXT,
  validAnswers,
} from "@winning/core/diagnosis-v3/testFixtures.js";
import { SCHEMA_VERSION } from "@winning/core/diagnosis-v3/version.js";
import { browserTimeZone } from "@winning/core/time/zone.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDesign } from "@/components/inquiry/design/designFixture";
import { SAMPLE_PAYLOAD } from "@/components/selfeval/report/testFixtures";
import { buildReport } from "@/lib/diagnosisReport";
import { makeInput } from "@/lib/diagnosisScoringTestFixtures";
import ReportViewer from "@/pages/console/coaching/ReportViewer";
import type { ListedRow, ServiceKey } from "@/pages/console/coaching/types";
import { problem, renderRoutes, stubApi } from "@/pages/console/testUtils";
import { buildReportFileName } from "@/pages/renewal/reportFileName";

const pdf = vi.hoisted(() => ({
  download: vi.fn(),
  token: vi.fn(),
}));

vi.mock("@/lib/report/downloadReportPdf", () => ({
  downloadReportPdf: pdf.download,
  getReportAccessToken: pdf.token,
}));

const ACTIONS = /인쇄|다운|내려받기|PDF|저장|공유|복사|다시 만들기|이어서/;

async function show(
  service: ServiceKey,
  body: unknown,
  row?: ListedRow,
  onClose: () => void = vi.fn(),
) {
  stubApi({
    [`GET /api/console/coaching/report?studentId=s1&service=${service}`]: {
      body,
    },
  });
  renderRoutes(
    [
      {
        path: "/p",
        element: (
          <ReportViewer
            studentId="s1"
            service={service}
            row={row}
            fallbackTitle="리포트"
            onClose={onClose}
          />
        ),
      },
    ],
    "/p",
  );
  return screen.findByRole("dialog");
}

/** 워터마크가 깔리고 동작 버튼은 buttons(기본은 닫기 하나)뿐이다. 목차 단추와 목차 항목은 동작이 아니라 이동이라 센다. */
function expectViewOnly(viewer: HTMLElement, buttons = ["닫기"]) {
  const actions = within(viewer)
    .getAllByRole("button")
    .filter((b) => !b.closest("nav") && b.textContent !== "목차");
  expect(
    within(viewer).getAllByText(/박지훈.*열람 전용/).length,
  ).toBeGreaterThan(0);
  expect(
    actions
      .filter((b) => ACTIONS.test(b.textContent ?? ""))
      .map((b) => b.textContent),
  ).toEqual(buttons.filter((name) => ACTIONS.test(name)));
  expect(actions.map((b) => b.textContent)).toEqual(buttons);
}

const diagnosisBody = (payload: unknown) => ({
  service: "diagnosis",
  title: "학습진단 리포트",
  report: {
    schema_version: SCHEMA_VERSION,
    diagnosed_at: "2026-11-10T03:00:00.000Z",
    payload,
    snapshot: null,
  },
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const inquiryEvaluation = {
  id: "e1",
  revision: 1,
  createdAt: "2026-10-06T00:00:00Z",
  total: 91.3,
  label: "ready_with_minor_edits",
  items: [],
  coreErrors: [],
  fixFirst: [],
  mustFix: [],
  checklist: [],
  sources: [],
  placeholders: {},
};

const inquiryBody = {
  service: "inquiry",
  title: "심화탐구 리포트",
  design: makeDesign(),
  evaluation: inquiryEvaluation,
};

describe("ReportViewer", () => {
  it("학습진단은 학생과 같은 v3 리포트 시트로 그리고 PDF 저장 버튼 하나만 둔다", async () => {
    const payload = JSON.parse(
      JSON.stringify(
        scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT),
      ),
    );
    const viewer = await show("diagnosis", {
      service: "diagnosis",
      title: "학습진단 리포트",
      report: {
        schema_version: SCHEMA_VERSION,
        diagnosed_at: "2026-11-10T03:00:00.000Z",
        payload,
        snapshot: null,
      },
    });
    await within(viewer).findAllByText(payload.pages.p1.title);
    expect(viewer.querySelectorAll(".fd-report-sheet").length).toBeGreaterThan(
      1,
    );
    expectViewOnly(viewer, ["PDF 저장", "닫기"]);
  });

  it("옛 학습진단 리포트도 학생과 같은 A4 시트로 그리고 모바일 PDF 안내와 학생용 버튼은 두지 않는다", async () => {
    const payload = JSON.parse(JSON.stringify(buildReport(makeInput())));
    const viewer = await show("diagnosis", {
      service: "diagnosis",
      title: "학습진단 리포트",
      report: {
        schema_version: "2026-08-v2",
        diagnosed_at: "2026-08-10T03:00:00.000Z",
        payload,
        snapshot: { profile: {} },
      },
    });
    await waitFor(() =>
      expect(
        viewer.querySelectorAll(".fd-report-sheet").length,
      ).toBeGreaterThan(1),
    );
    const sheets = viewer.querySelector(".fd-desktop-report");
    expect(sheets?.classList.contains("hidden")).toBe(false);
    expect(viewer.querySelector(".fd-mobile-notice")).toBeNull();
    expectViewOnly(viewer, ["PDF 저장", "닫기"]);
  });

  it("수행평가 결과 리포트는 학생과 같은 점수 카드와 섹션 뷰로 그린다", async () => {
    const viewer = await show("performance", performanceBody);
    expect(
      await within(viewer).findByRole("heading", { name: "보완할 점" }),
    ).toBeTruthy();
    expect(within(viewer).getAllByText("100점 만점에 80점")).toHaveLength(1);
    expect(
      within(viewer).getAllByText("수행평가 종합 의견").length,
    ).toBeGreaterThan(0);
    expect(within(viewer).getByText("근거를 더 쓰세요")).toBeTruthy();
    expect(viewer.querySelectorAll(".performance-report-surface").length).toBe(
      1,
    );
    expectViewOnly(viewer);
  });

  it("자기평가는 학생과 같은 리포트 문서로 그리고 다시 만들기 버튼은 두지 않는다", async () => {
    const viewer = await show("selfeval", {
      service: "selfeval",
      title: "자기평가 리포트",
      report: { ...SAMPLE_PAYLOAD, composeMissing: true },
    });
    expect(
      (await within(viewer).findAllByText(SAMPLE_PAYLOAD.cover.subjectTitle))
        .length,
    ).toBeGreaterThan(0);
    expect(
      within(viewer).getByText("설명 문장을 만들지 못해 비워 두었어요."),
    ).toBeTruthy();
    expectViewOnly(viewer);
  });

  it("성장설계는 학생과 같은 리포트 본문으로 그린다", async () => {
    const viewer = await show("growth", {
      service: "growth",
      title: "성장설계 리포트",
      report: {
        narrative: { theme: "생명과학 탐구", subthemes: null, stage: "탐색" },
        overview: [],
        sections: [
          {
            id: "2-01",
            title: "탐구 주제 정리",
            format: "text",
            body: "세포 호흡을 더 파고든다",
          },
        ],
        omitted: null,
        excludedSectionIds: [],
      },
    });
    expect(
      (await within(viewer).findAllByText("생명과학 탐구")).length,
    ).toBeGreaterThan(0);
    expect(
      within(viewer).getAllByText("탐구 주제 정리").length,
    ).toBeGreaterThan(0);
    expect(within(viewer).getByText("꼭 알아 두세요")).toBeTruthy();
    expectViewOnly(viewer);
  });

  it("심화탐구 결과 리포트는 보관함 상세와 같은 본문으로 그린다", async () => {
    const viewer = await show("inquiry", inquiryBody);
    expect(
      await within(viewer).findByRole("region", { name: "총점" }),
    ).toBeTruthy();
    expect(
      within(viewer).queryAllByText(inquiryBody.design.verifiability),
    ).toHaveLength(0);
    expectViewOnly(viewer);
  });

  describe("목표관리", () => {
    const goalBody = (
      activePeriod: string,
      narrative: string,
      kpis: { label: string; value: string }[] = [],
    ) => ({
      service: "goal",
      title: "목표관리 리포트",
      report: {
        period: "monthly",
        heading: "월간 성장 리포트",
        periodLabel: `${activePeriod}-01 ~ ${activePeriod}-30`,
        periodOptions: [
          { value: "2026-11", label: "이번 달 2026년 11월" },
          { value: "2026-10", label: "2026년 10월" },
        ],
        activePeriod,
        hero: { narrative, kpis },
        overview: {
          achievement: { rows: [] },
          studyTime: { bars: [] },
          condition: { rows: [] },
        },
        execution: {
          subjectShare: { rows: [] },
          timeSlot: { rows: [] },
          distraction: { rows: [] },
        },
        outcome: {
          coreItems: { rows: [] },
          conditionTiles: { tiles: [] },
          admission: {},
        },
        mentorComment: null,
        admission: {
          upper: {
            university: "가나대 경영학과",
            susi: { delta: { direction: "up", value: "0%p" }, rate: 0 },
            jeongsi: { delta: { direction: "up", value: "0%p" }, rate: 0 },
          },
          lower: {
            university: "",
            susi: { delta: { direction: "up", value: "0%p" }, rate: 0 },
            jeongsi: { delta: { direction: "up", value: "0%p" }, rate: 0 },
          },
        },
      },
    });

    const open = () =>
      renderRoutes(
        [
          {
            path: "/p",
            element: (
              <ReportViewer
                studentId="s1"
                service="goal"
                fallbackTitle="리포트"
                onClose={vi.fn()}
              />
            ),
          },
        ],
        "/p",
      );

    it("월별 성장 리포트를 이번 달로 열고 주간 탭과 PDF 저장 없이 달 선택만 둔다", async () => {
      stubApi({
        "GET /api/console/coaching/report?studentId=s1&service=goal": {
          body: goalBody("2026-11", "이번 달도 수고했어요"),
        },
      });
      open();
      const viewer = await screen.findByRole("dialog");
      expect(
        await within(viewer).findByText("이번 달도 수고했어요"),
      ).toBeTruthy();
      expect(within(viewer).getByLabelText("리포트 기간 선택")).toHaveValue(
        "2026-11",
      );
      expect(within(viewer).queryByRole("tab")).toBeNull();
      expect(within(viewer).queryByText("내신 리포트")).toBeNull();
      expectViewOnly(viewer);
    });

    it("왼쪽 요약에는 본문 머리 카드가 보이는 값 중 앞의 둘만 놓는다", async () => {
      stubApi({
        "GET /api/console/coaching/report?studentId=s1&service=goal": {
          body: goalBody("2026-11", "이번 달도 수고했어요", [
            { label: "달성률", value: "82%" },
            { label: "공부 시간", value: "34시간" },
            { label: "집중도", value: "좋음" },
          ]),
        },
      });
      open();
      const viewer = await screen.findByRole("dialog");
      const notes = await within(viewer).findByRole("region", { name: "요약" });
      expect(
        within(notes)
          .getAllByRole("term")
          .map((t) => [t.textContent, t.nextElementSibling?.textContent]),
      ).toEqual([
        ["달성률", "82%"],
        ["공부 시간", "34시간"],
      ]);
    });

    it("요약은 어느 폭에서도 본문 위에 두고 왼쪽 칸으로 옮기지 않는다", async () => {
      stubApi({
        "GET /api/console/coaching/report?studentId=s1&service=goal": {
          body: goalBody("2026-11", "이번 달도 수고했어요", [
            { label: "달성률", value: "82%" },
          ]),
        },
      });
      open();
      const viewer = await screen.findByRole("dialog");
      const notes = await within(viewer).findByRole("region", { name: "요약" });
      expect(notes.outerHTML).not.toContain("112rem");
      expect(viewer.querySelector("[data-measure]")?.className).not.toContain(
        "112rem",
      );
    });

    it("달을 고르면 그 달로 새로 요청해 그 달의 리포트를 보여 준다", async () => {
      const calls = stubApi({
        "GET /api/console/coaching/report?studentId=s1&service=goal": {
          body: goalBody("2026-11", "이번 달도 수고했어요"),
        },
        "GET /api/console/coaching/report?studentId=s1&service=goal&period=2026-10":
          { body: goalBody("2026-10", "지난달 기록이에요") },
      });
      open();
      const viewer = await screen.findByRole("dialog");
      fireEvent.change(
        await within(viewer).findByLabelText("리포트 기간 선택"),
        {
          target: { value: "2026-10" },
        },
      );
      expect(await within(viewer).findByText("지난달 기록이에요")).toBeTruthy();
      expect(calls.map((c) => c.key)).toContain(
        "GET /api/console/coaching/report?studentId=s1&service=goal&period=2026-10",
      );
      expect(within(viewer).getByLabelText("리포트 기간 선택")).toHaveValue(
        "2026-10",
      );
      expectViewOnly(viewer);
    });

    it("만들 수 없는 학생은 열람할 리포트가 없다고 안내한다", async () => {
      stubApi({
        "GET /api/console/coaching/report?studentId=s1&service=goal": problem(
          404,
          "NO_REPORT",
          "열람할 리포트가 없습니다.",
        ),
      });
      open();
      const viewer = await screen.findByRole("dialog");
      expect(
        await within(viewer).findByText("열람할 리포트가 없어요"),
      ).toBeTruthy();
      expect(within(viewer).queryByLabelText("리포트 기간 선택")).toBeNull();
    });
  });

  it("PDF 저장은 리포트 시트만 담아 콘솔 경로로 보내고 워터마크는 서버가 넣는다", async () => {
    pdf.token.mockResolvedValue("tok");
    const payload = JSON.parse(
      JSON.stringify(
        scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT),
      ),
    );
    const viewer = await show("diagnosis", diagnosisBody(payload));
    await within(viewer).findAllByText(payload.pages.p1.title);

    fireEvent.click(within(viewer).getByRole("button", { name: "PDF 저장" }));

    await waitFor(() => expect(pdf.download).toHaveBeenCalledTimes(1));
    const input = pdf.download.mock.calls[0]?.[0];
    expect(input).toMatchObject({
      accessToken: "tok",
      endpoint: "/api/console/coaching/report-pdf",
      extraFields: { studentId: "s1", timeZone: browserTimeZone() },
      filename: buildReportFileName({
        studentName: null,
        diagnosedAt: "2026-11-10T03:00:00.000Z",
      }),
    });
    expect(input.html).toContain("fd-report-sheet");
    expect(input.html).not.toContain("열람 전용");
  });

  it("토큰이 없으면 보내지 않고 안내만 띄운다", async () => {
    pdf.token.mockResolvedValue(null);
    const payload = JSON.parse(
      JSON.stringify(
        scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT),
      ),
    );
    const viewer = await show("diagnosis", diagnosisBody(payload));
    await within(viewer).findAllByText(payload.pages.p1.title);

    fireEvent.click(within(viewer).getByRole("button", { name: "PDF 저장" }));

    expect(
      await within(viewer).findByText(/PDF를 만들지 못했어요/),
    ).toBeTruthy();
    expect(pdf.download).not.toHaveBeenCalled();
  });

  it("리포트가 없거나 불러오는 중이면 PDF 저장 버튼이 없다", async () => {
    stubApi({
      "GET /api/console/coaching/report?studentId=s1&service=diagnosis":
        problem(404, "NO_REPORT"),
    });
    renderRoutes(
      [
        {
          path: "/p",
          element: (
            <ReportViewer
              studentId="s1"
              service="diagnosis"
              fallbackTitle="리포트"
              onClose={vi.fn()}
            />
          ),
        },
      ],
      "/p",
    );
    const viewer = await screen.findByRole("dialog");
    expect(
      within(viewer).queryByRole("button", { name: "PDF 저장" }),
    ).toBeNull();
    await within(viewer).findByText("열람할 리포트가 없어요");
    expect(
      within(viewer).queryByRole("button", { name: "PDF 저장" }),
    ).toBeNull();
  });
});

const performanceBody = {
  service: "performance",
  title: "수행평가 리포트",
  design: {
    sections: [
      {
        id: "topic",
        label: "주제 설계",
        blocks: [
          {
            kind: "keyValue",
            rows: [{ label: "주제명", content: "광합성 속도" }],
          },
        ],
      },
    ],
  },
  evaluation: {
    score: 80,
    summary: "수행평가 종합 의견",
    sections: [{ id: "fix", label: "보완할 점", text: "근거를 더 쓰세요" }],
  },
};

describe("ReportViewer 머리글", () => {
  it("목록 줄에서 열면 줄 제목을 제목으로, 서비스 이름과 줄 정보를 그 아래 한 줄로 보인다", async () => {
    const viewer = await show("performance", performanceBody, {
      title: "함수 탐구",
      facts: [
        { label: "과목", value: "수학" },
        { label: "상태", value: "피드백 완료" },
      ],
    });
    expect(
      await within(viewer).findByRole("heading", { name: "함수 탐구" }),
    ).toBeTruthy();
    const meta = within(viewer).getByTestId("report-meta");
    expect(meta.textContent).toContain("수행평가");
    expect(meta.textContent).toContain("수학");
    expect(meta.textContent).toContain("피드백 완료");
  });

  it("제목과 줄 정보 한 줄은 한국어를 어절 단위로만 줄바꿈한다", async () => {
    const viewer = await show("performance", performanceBody, {
      title: "함수 탐구",
      facts: [{ label: "과목", value: "수학" }],
    });
    // break-keep 은 상속되므로 머리글 묶음 칸에 있으면 제목과 줄 정보 둘 다 따른다.
    const title = await within(viewer).findByRole("heading", {
      name: "함수 탐구",
    });
    expect(title.closest(".break-keep")).not.toBeNull();
    expect(
      within(viewer).getByTestId("report-meta").closest(".break-keep"),
    ).not.toBeNull();
  });

  it("목록 줄 없이 열면 리포트 제목을 쓰고 서비스 이름만 보인다", async () => {
    const viewer = await show("performance", performanceBody);
    expect(
      await within(viewer).findByRole("heading", { name: "수행평가 리포트" }),
    ).toBeTruthy();
    expect(within(viewer).getByTestId("report-meta").textContent).toBe(
      "수행평가",
    );
  });
});

describe("ReportViewer 설계 리포트와 결과 리포트", () => {
  it("결과 리포트가 있으면 결과 리포트를 먼저 열고 그 한쪽만 그린다", async () => {
    const viewer = await show("performance", performanceBody);
    const tabs = await within(viewer).findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "설계 리포트",
      "결과 리포트",
    ]);
    expect(
      within(viewer).getByRole("tab", { name: "결과 리포트" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(within(viewer).getByText("근거를 더 쓰세요")).toBeTruthy();
    expect(within(viewer).queryByText("광합성 속도")).toBeNull();
  });

  it("설계 리포트 쪽을 고르면 설계 리포트만 그린다", async () => {
    const viewer = await show("performance", performanceBody);
    fireEvent.click(
      await within(viewer).findByRole("tab", { name: "설계 리포트" }),
    );
    expect(within(viewer).getByText("광합성 속도")).toBeTruthy();
    expect(within(viewer).queryByText("근거를 더 쓰세요")).toBeNull();
    expect(
      within(viewer).getByRole("tab", { name: "설계 리포트" }),
    ).toHaveAttribute("aria-selected", "true");
  });

  it("결과 리포트가 없으면 설계 리포트를 먼저 열고 결과 쪽은 없음 표시로 끈다", async () => {
    const viewer = await show("performance", {
      ...performanceBody,
      evaluation: null,
    });
    expect(await within(viewer).findByText("광합성 속도")).toBeTruthy();
    const missing = within(viewer).getByRole("tab", {
      name: "결과 리포트 없음",
    });
    expect(missing).toBeDisabled();
    expect(
      within(viewer).getByRole("tab", { name: "설계 리포트" }),
    ).toHaveAttribute("aria-selected", "true");
  });

  it("설계 리포트가 없으면 결과 리포트를 열고 설계 쪽은 없음 표시로 끈다", async () => {
    const viewer = await show("performance", {
      ...performanceBody,
      design: null,
    });
    expect(await within(viewer).findByText("근거를 더 쓰세요")).toBeTruthy();
    expect(
      within(viewer).getByRole("tab", { name: "설계 리포트 없음" }),
    ).toBeDisabled();
    expect(within(viewer).queryByText("설계 리포트")).toBeNull();
  });

  it("심화탐구도 같은 선택을 두고 설계 리포트를 고르면 설계 본문만 그린다", async () => {
    const viewer = await show("inquiry", inquiryBody);
    fireEvent.click(
      await within(viewer).findByRole("tab", { name: "설계 리포트" }),
    );
    expect(
      within(viewer).getAllByText(inquiryBody.design.verifiability).length,
    ).toBeGreaterThan(0);
    expect(within(viewer).queryByRole("region", { name: "총점" })).toBeNull();
  });

  it("고르면 본문 스크롤을 맨 위로 되돌린다", async () => {
    const viewer = await show("performance", performanceBody);
    const scroller = await within(viewer).findByRole("region", {
      name: "리포트 본문",
    });
    scroller.scrollTop = 300;
    fireEvent.click(within(viewer).getByRole("tab", { name: "설계 리포트" }));
    expect(scroller.scrollTop).toBe(0);
  });

  it.each(["diagnosis", "goal", "growth", "selfeval"] as const)(
    "%s 에는 설계와 결과 선택을 두지 않는다",
    async (service) => {
      stubApi({
        [`GET /api/console/coaching/report?studentId=s1&service=${service}`]:
          problem(404, "NO_REPORT"),
      });
      renderRoutes(
        [
          {
            path: "/p",
            element: (
              <ReportViewer
                studentId="s1"
                service={service}
                fallbackTitle="리포트"
                onClose={vi.fn()}
              />
            ),
          },
        ],
        "/p",
      );
      const viewer = await screen.findByRole("dialog");
      await within(viewer).findByText("열람할 리포트가 없어요");
      expect(within(viewer).queryByRole("tablist")).toBeNull();
    },
  );
});

describe("ReportViewer 왼쪽 요약 칸", () => {
  const row: ListedRow = {
    title: "함수 탐구",
    facts: [
      { label: "과목", value: "수학" },
      { label: "상태", value: "피드백 완료" },
      { label: "점수", value: "" },
    ],
  };

  it("수행평가는 평가 점수만 요약에 놓고 줄 정보는 머리글 한 줄에 둔다", async () => {
    const viewer = await show("performance", performanceBody, row);
    const notes = await within(viewer).findByRole("region", { name: "요약" });
    const pairs = within(notes)
      .getAllByRole("term")
      .map((t) => [t.textContent, t.nextElementSibling?.textContent]);
    expect(pairs).toEqual([["평가 점수", "80/ 100"]]);
    const meta = within(viewer).getByTestId("report-meta");
    expect(meta).toHaveTextContent("수학");
    expect(meta).toHaveTextContent("피드백 완료");
  });

  it("머리 숫자가 있으면 같은 점수를 담은 줄 정보는 머리글에도 다시 적지 않는다", async () => {
    const viewer = await show("performance", performanceBody, {
      title: "함수 탐구",
      facts: [
        { label: "과목", value: "수학" },
        { label: "점수", value: "80점" },
        { label: "평가 점수", value: "80" },
        { label: "결과", value: "80점" },
      ],
    });
    await within(viewer).findByRole("region", { name: "요약" });
    expect(within(viewer).getByTestId("report-meta").textContent).toBe(
      "수행평가수학",
    );
  });

  it("머리 숫자가 있으면 이름에 점수가 든 줄 정보는 값이 달라도(반올림 점수) 머리글에 적지 않는다", async () => {
    const viewer = await show(
      "inquiry",
      { ...inquiryBody, evaluation: { ...inquiryEvaluation, total: 33.8 } },
      {
        title: "탐구",
        facts: [
          { label: "과목", value: "수학" },
          { label: "평가 점수", value: "34점" },
        ],
      },
    );
    await within(viewer).findByRole("region", { name: "요약" });
    const meta = within(viewer).getByTestId("report-meta");
    expect(meta).toHaveTextContent("수학");
    expect(meta).not.toHaveTextContent("34점");
  });

  it("머리 숫자가 없으면 줄 정보는 머리글에 그대로 둔다", async () => {
    const viewer = await show(
      "performance",
      { ...performanceBody, evaluation: null },
      { title: "함수 탐구", facts: [{ label: "점수", value: "50점" }] },
    );
    await within(viewer).findByText("광합성 속도");
    expect(within(viewer).getByTestId("report-meta")).toHaveTextContent("50점");
  });

  it("값이 없는 요약은 만들지 않고 대신 넣는 글도 없다", async () => {
    const viewer = await show(
      "performance",
      {
        ...performanceBody,
        evaluation: {
          ...performanceBody.evaluation,
          score: null,
          summary: " ",
        },
      },
      row,
    );
    await within(viewer).findByText("근거를 더 쓰세요");
    expect(within(viewer).queryByRole("region", { name: "요약" })).toBeNull();
  });

  it("보일 요약이 하나도 없으면 요약 칸을 두지 않는다", async () => {
    const viewer = await show("performance", {
      ...performanceBody,
      evaluation: null,
    });
    await within(viewer).findByText("광합성 속도");
    expect(within(viewer).queryByRole("region", { name: "요약" })).toBeNull();
  });

  it("평가 점수는 설계 리포트를 보고 있어도 왼쪽에 둔다", async () => {
    const viewer = await show("performance", performanceBody);
    fireEvent.click(
      await within(viewer).findByRole("tab", { name: "설계 리포트" }),
    );
    expect(
      within(within(viewer).getByRole("region", { name: "요약" })).getByText(
        "평가 점수",
      ),
    ).toBeTruthy();
  });
});

describe("ReportViewer 서비스별 요약", () => {
  const pairs = (notes: HTMLElement) =>
    within(notes)
      .getAllByRole("term")
      .map((t) => [t.textContent, t.nextElementSibling?.textContent]);

  it("심화탐구는 본문 총점 카드와 같은 총점과 제출 판정을 놓는다", async () => {
    const viewer = await show("inquiry", inquiryBody);
    const notes = await within(viewer).findByRole("region", { name: "요약" });
    expect(pairs(notes)).toEqual([
      ["총점", "91.3/ 100"],
      ["제출 판정", "소규모 보완 후 제출 가능"],
    ]);
  });

  it("심화탐구는 먼저 고칠 것 첫 건의 할 일을 제출 판정 뒤에 놓고 줄 정보는 요약에 넣지 않는다", async () => {
    const viewer = await show(
      "inquiry",
      {
        ...inquiryBody,
        evaluation: {
          ...inquiryEvaluation,
          fixFirst: [
            {
              location: "III",
              problem: "규모 보정 과정이 한 줄뿐",
              impact: "근거가 약해짐",
              action: "사육두수로 나눈 과정을 적기",
              check: "계산식이 본문에 있는가",
            },
          ],
        },
      },
      { title: "탐구", facts: [{ label: "과목", value: "수학" }] },
    );
    const notes = await within(viewer).findByRole("region", { name: "요약" });
    expect(pairs(notes)).toEqual([
      ["총점", "91.3/ 100"],
      ["제출 판정", "소규모 보완 후 제출 가능"],
      ["먼저 고칠 것", "사육두수로 나눈 과정을 적기"],
    ]);
    // 줄 정보는 머리글 한 줄에 있다.
    expect(within(viewer).getByTestId("report-meta")).toHaveTextContent("수학");
  });

  it("성장설계는 본문 첫 카드의 대주제를 놓는다", async () => {
    const report = {
      narrative: { theme: "생명과학 탐구", subthemes: null, stage: "탐색" },
      overview: [],
      sections: [],
      omitted: null,
      excludedSectionIds: [],
    };
    const viewer = await show("growth", {
      service: "growth",
      title: "성장설계 리포트",
      report,
    });
    const notes = await within(viewer).findByRole("region", { name: "요약" });
    expect(pairs(notes)).toEqual([["이 학생의 대주제", "생명과학 탐구"]]);
  });

  it("머리글 제목과 값이 똑같은 요약은 놓지 않는다", async () => {
    const report = {
      narrative: { theme: "생명과학 탐구", subthemes: null, stage: "탐색" },
      overview: [],
      sections: [],
      omitted: null,
      excludedSectionIds: [],
    };
    const viewer = await show(
      "growth",
      { service: "growth", title: "성장설계 리포트", report },
      { title: "생명과학 탐구", facts: [] },
    );
    await within(viewer).findByRole("heading", { name: "생명과학 탐구" });
    await waitFor(() =>
      expect(within(viewer).queryByText("불러오는 중")).toBeNull(),
    );
    expect(within(viewer).queryByRole("region", { name: "요약" })).toBeNull();
  });

  it("요약 칸은 한국어를 어절 단위로만 줄바꿈한다", async () => {
    const viewer = await show("performance", performanceBody, {
      title: "함수 탐구",
      facts: [{ label: "과목", value: "수학" }],
    });
    const notes = await within(viewer).findByRole("region", { name: "요약" });
    expect(notes).toHaveClass("break-keep");
  });

  it("성장설계 대주제가 비어 있으면 요약을 만들지 않는다", async () => {
    const viewer = await show("growth", {
      service: "growth",
      title: "성장설계 리포트",
      report: {
        narrative: { theme: null, subthemes: null, stage: "탐색" },
        overview: [],
        sections: [],
        omitted: null,
        excludedSectionIds: [],
      },
    });
    await waitFor(() =>
      expect(within(viewer).queryByText("불러오는 중")).toBeNull(),
    );
    expect(within(viewer).queryByRole("region", { name: "요약" })).toBeNull();
  });

  it("머리 값이 없는 서비스는 줄 정보가 있어도 요약 칸을 두지 않는다", async () => {
    const viewer = await show(
      "selfeval",
      {
        service: "selfeval",
        title: "자기평가 리포트",
        report: { ...SAMPLE_PAYLOAD, composeMissing: true },
      },
      {
        title: "탐구 활동",
        facts: [{ label: "학기", value: "2026년 1학기" }],
      },
    );
    await within(viewer).findAllByText(SAMPLE_PAYLOAD.cover.subjectTitle);
    expect(within(viewer).queryByRole("region", { name: "요약" })).toBeNull();
    expect(within(viewer).getByTestId("report-meta")).toHaveTextContent(
      "2026년 1학기",
    );
  });
});

describe("ReportViewer 목차", () => {
  const scrollTo = vi.fn();

  beforeEach(() => {
    Object.defineProperty(Element.prototype, "scrollTo", {
      configurable: true,
      value: scrollTo,
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollTo");
  });

  const evaluationBody = {
    ...performanceBody,
    evaluation: {
      score: 80,
      summary: "수행평가 종합 의견",
      sections: [
        { id: "fix", label: "보완할 점", text: "근거를 더 쓰세요" },
        { id: "next", label: "다음 계획", text: "자료를 모으세요" },
      ],
    },
  };

  // 목차는 본문이 그려진 뒤 DOM 을 읽어 만들므로 한 박자 늦게 나타난다.
  const rail = (viewer: HTMLElement) =>
    within(viewer).findByRole("navigation", { name: "목차" });

  it("지금 그려진 본문의 제목을 차례대로 목차에 올린다", async () => {
    const viewer = await show("performance", evaluationBody);
    await within(viewer).findByText("근거를 더 쓰세요");
    expect(
      within(await rail(viewer))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["종합 평가 점수", "보완할 점", "다음 계획"]);
  });

  it("제목이 둘보다 적으면 목차를 두지 않는다", async () => {
    const viewer = await show("performance", {
      ...performanceBody,
      evaluation: null,
    });
    await within(viewer).findByText("광합성 속도");
    await act(async () => {}); // 본문 DOM 을 읽는 감시자가 돌 시간을 준다
    expect(
      within(viewer).queryByRole("navigation", { name: "목차" }),
    ).toBeNull();
    expect(within(viewer).queryByRole("button", { name: "목차" })).toBeNull();
  });

  it("목차 항목을 누르면 본문을 그 제목 쪽으로 스크롤하고 제목에 초점을 옮긴다", async () => {
    const viewer = await show("performance", evaluationBody);
    await within(viewer).findByText("근거를 더 쓰세요");
    fireEvent.click(
      within(await rail(viewer)).getByRole("button", { name: "다음 계획" }),
    );
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo.mock.instances[0]).toBe(
      within(viewer).getByRole("region", { name: "리포트 본문" }),
    );
    expect(document.activeElement).toBe(
      within(viewer).getByRole("heading", { name: "다음 계획" }),
    );
  });

  it("스크롤로 들어온 제목을 목차에서 현재 위치로 표시한다", async () => {
    const viewer = await show("performance", evaluationBody);
    await within(viewer).findByText("근거를 더 쓰세요");
    const nav = await rail(viewer);
    const current = () =>
      within(nav)
        .getAllByRole("button")
        .filter((b) => b.getAttribute("aria-current") === "true")
        .map((b) => b.textContent);
    expect(current()).toEqual(["종합 평가 점수"]);
    // 배치가 없는 jsdom 이라 제목 위치를 직접 정한다. 칸 위 0 에서 6rem(96px) 줄 아래로 내려간 제목은 아직 지나지 않았다.
    const tops: Record<string, number> = {
      "종합 평가 점수": -400,
      "보완할 점": 40,
      "다음 계획": 500,
    };
    for (const [name, top] of Object.entries(tops)) {
      vi.spyOn(
        within(viewer).getByRole("heading", { name }),
        "getBoundingClientRect",
      ).mockReturnValue({ top } as DOMRect);
    }
    document.documentElement.style.fontSize = "16px";
    fireEvent.scroll(
      within(viewer).getByRole("region", { name: "리포트 본문" }),
    );
    expect(current()).toEqual(["보완할 점"]);
  });

  it("오른쪽 목차는 2px 줄 위에 항목마다 왼쪽 줄을 두고 현재 항목만 남색이며 머리글 메뉴에는 줄을 두지 않는다", async () => {
    const viewer = await show("performance", evaluationBody);
    await within(viewer).findByText("근거를 더 쓰세요");
    const nav = await rail(viewer);
    expect(nav.querySelector("ul")?.className).toContain("border-l-2");
    expect(nav.querySelector("ul")?.className).toContain("border-line");
    const items = within(nav).getAllByRole("button");
    for (const item of items) {
      for (const c of ["-ml-0.5", "rounded-none", "border-l-2", "pl-3"]) {
        expect(item.className).toContain(c);
      }
    }
    expect(items[0]?.className).toContain("border-primary");
    expect(items[1]?.className).toContain("border-transparent");
    fireEvent.click(within(viewer).getByRole("button", { name: "목차" }));
    const list = within(viewer).getByRole("navigation", { name: "목차 메뉴" });
    expect(list.querySelector("ul")?.className).not.toContain("border-l-2");
    expect(within(list).getAllByRole("button")[0]?.className).not.toContain(
      "border-l-2",
    );
  });

  it("설계와 결과를 바꾸면 목차를 그 쪽의 제목으로 다시 만든다", async () => {
    const viewer = await show("performance", {
      ...evaluationBody,
      design: {
        sections: [
          { id: "a", label: "주제 설계", text: "가" },
          { id: "b", label: "자료 설계", text: "나" },
        ],
      },
    });
    await within(viewer).findByText("근거를 더 쓰세요");
    fireEvent.click(within(viewer).getByRole("tab", { name: "설계 리포트" }));
    await waitFor(() =>
      expect(
        within(within(viewer).getByRole("navigation", { name: "목차" }))
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual(["주제 설계", "자료 설계"]),
    );
  });

  it("넓지 않은 화면에서는 머리글의 목차 단추가 같은 목록을 열고 항목을 누르면 닫힌다", async () => {
    const viewer = await show("performance", evaluationBody);
    await within(viewer).findByText("근거를 더 쓰세요");
    const menu = await within(viewer).findByRole("button", { name: "목차" });
    expect(menu).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(menu);
    expect(menu).toHaveAttribute("aria-expanded", "true");
    const list = within(viewer).getByRole("navigation", { name: "목차 메뉴" });
    fireEvent.click(within(list).getByRole("button", { name: "다음 계획" }));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(menu).toHaveAttribute("aria-expanded", "false");
  });
});

describe("ReportViewer 머리글 좁은 화면", () => {
  it("설계와 결과 선택 칸은 줄을 바꾸지 않고, 오른쪽 묶음은 모자라면 줄을 바꾼다", async () => {
    const viewer = await show("performance", {
      ...performanceBody,
      evaluation: null,
    });
    const tab = await within(viewer).findByRole("tab", {
      name: "결과 리포트 없음",
    });
    expect(tab).toHaveClass("whitespace-nowrap");
    expect(
      within(viewer).getByRole("tab", { name: "설계 리포트" }),
    ).toHaveClass("whitespace-nowrap");
    const group = viewer.querySelector("header > div:last-child");
    expect(group).toHaveClass("flex-wrap");
    expect(group?.contains(tab)).toBe(true);
  });
});

describe("ReportViewer 틀 다듬기", () => {
  const rowFacts = {
    title: "함수 탐구",
    facts: [{ label: "과목", value: "수학" }],
  };

  it("본문 옆 요약 칸은 목차 칸처럼 위에 붙어 따라오고 요약 숫자 뒤 단위에 간격을 둔다", async () => {
    const viewer = await show("performance", performanceBody, rowFacts);
    const notes = await within(viewer).findByRole("region", { name: "요약" });
    for (const c of [
      "min-[112rem]:sticky",
      "min-[112rem]:top-0",
      "min-[112rem]:self-start",
    ]) {
      expect(notes.className).toContain(c);
    }
    expect(within(notes).getByText("/ 100")).toHaveClass("ml-1");
  });

  it("옆에 서지 않는 요약 칸은 붙어 따라오지 않는다", async () => {
    const viewer = await show(
      "growth",
      {
        service: "growth",
        title: "성장설계 리포트",
        report: {
          narrative: { theme: "생명과학 탐구", subthemes: null, stage: "탐색" },
          overview: [],
          sections: [],
          omitted: null,
          excludedSectionIds: [],
        },
      },
      { title: "다른 제목", facts: [] },
    );
    const notes = await within(viewer).findByRole("region", { name: "요약" });
    expect(notes.className).not.toContain("sticky");
  });

  it("본문 스크롤 칸의 왼쪽 여백은 머리글과 같은 px-6 이다", async () => {
    const viewer = await show("performance", performanceBody);
    expect(
      within(viewer).getByRole("region", { name: "리포트 본문" }).className,
    ).toContain("px-6");
  });

  it("목차로 옮긴 초점이 브라우저 기본 윤곽선을 그리지 않게 한다", async () => {
    const viewer = await show("performance", performanceBody);
    await within(viewer).findByText("근거를 더 쓰세요");
    expect(viewer.querySelector("[data-measure]")?.className).toContain(
      "[&_[tabindex='-1']:focus]:outline-none",
    );
  });
});

describe("ReportViewer 목차 메뉴 Esc", () => {
  it("Esc 는 목차 메뉴만 닫고 단추로 초점을 돌려주며 한 번 더 누르면 창이 닫힌다", async () => {
    const onClose = vi.fn();
    const viewer = await show(
      "performance",
      {
        ...performanceBody,
        evaluation: {
          score: 80,
          summary: "수행평가 종합 의견",
          sections: [
            { id: "fix", label: "보완할 점", text: "근거를 더 쓰세요" },
            { id: "next", label: "다음 계획", text: "자료를 모으세요" },
          ],
        },
      },
      undefined,
      onClose,
    );
    await within(viewer).findByText("근거를 더 쓰세요");
    const menu = await within(viewer).findByRole("button", { name: "목차" });
    fireEvent.click(menu);
    const list = within(viewer).getByRole("navigation", { name: "목차 메뉴" });
    fireEvent.keyDown(within(list).getAllByRole("button")[0] as HTMLElement, {
      key: "Escape",
    });
    expect(menu).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(menu);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(menu, { key: "Escape" });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe("ReportViewer 워터마크", () => {
  it("열람자 표시를 여섯 곳에 옅게 비스듬히 깐다", async () => {
    const viewer = await show("performance", performanceBody);
    const marks = await within(viewer).findAllByText(
      "박지훈 SM26HB83K7MPQ2 열람 전용",
    );
    expect(marks).toHaveLength(6);
    for (const mark of marks) {
      expect(mark.className).toContain("text-ink-sub/9");
      expect(mark.className).toContain("-rotate-12");
      // 글자 가운데를 자리에 맞춰 양쪽 끝이 잘리지 않게 하고, 좁은 화면에서는 가운데 한 줄에만 놓는다.
      expect(mark.className).toContain("-translate-x-1/2");
      expect(mark.className).toContain("-translate-y-1/2");
      expect(mark.className).toMatch(/(^| )left-1\/2( |$)/);
      expect(mark.className).toMatch(/sm:left-\[(28|72)%\]/);
    }
    // 좁은 화면의 한 줄은 서로 겹치지 않는 높이다.
    const tops = marks.map(
      (m) => /(?:^| )top-\[(\d+)%\]/.exec(m.className)?.[1],
    );
    expect(new Set(tops).size).toBe(6);
  });

  it("인쇄물에서는 통째로 숨기고 글 선택과 오른쪽 클릭 메뉴를 막는다", async () => {
    const viewer = await show("performance", performanceBody);
    expect(viewer.querySelector("style")?.textContent).toBe(
      "@media print { .coaching-report-viewer { display: none !important; } }",
    );
    expect(viewer.classList.contains("coaching-report-viewer")).toBe(true);
    expect(viewer.classList.contains("select-none")).toBe(true);
    expect(fireEvent.contextMenu(viewer)).toBe(false);
  });
});

describe("ReportViewer 본문 폭", () => {
  it("글 리포트는 읽기 좋은 폭으로 좁히고 설계된 문서는 자기 폭 그대로 둔다", async () => {
    const text = await show("performance", performanceBody);
    await within(text).findByText("근거를 더 쓰세요");
    expect(
      text.querySelector("[data-measure]")?.getAttribute("data-measure"),
    ).toBe("reading");
    // 학생 수행평가 리포트 창 본문(performance-report-body)의 max-w-282 와 같은 70.5rem 이다.
    expect(text.querySelector("[data-measure]")?.className).toContain(
      "max-w-[70.5rem]",
    );
    cleanup();

    // 학생 심화탐구 기록 화면 본문(ReportDetailPage BODY)의 83.75rem 이다.
    const inquiry = await show("inquiry", inquiryBody);
    await within(inquiry).findAllByText(/총점/);
    expect(inquiry.querySelector("[data-measure]")?.className).toContain(
      "max-w-[83.75rem]",
    );
    cleanup();

    const doc = await show("selfeval", {
      service: "selfeval",
      title: "자기평가 리포트",
      report: { ...SAMPLE_PAYLOAD, composeMissing: true },
    });
    await within(doc).findAllByText(SAMPLE_PAYLOAD.cover.subjectTitle);
    const body = doc.querySelector("[data-measure]");
    expect(body?.getAttribute("data-measure")).toBe("document");
    expect(body?.className).not.toContain("max-w-");
    expect(body?.className).toContain("overflow-x-auto");
  });
});

describe("ReportViewer 창 폭과 세 칸", () => {
  it("창은 화면 폭에서 4rem 을 뺀 만큼, 최대 90rem 까지 넓어진다", async () => {
    const viewer = await show("performance", performanceBody);
    expect(viewer.className).toContain(
      "sm:max-w-[min(90rem,calc(100vw-4rem))]",
    );
    expect(viewer.className).not.toContain("sm:max-w-[90rem]");
    expect(viewer.className).toContain("max-w-none");
  });

  it("요약이 본문 옆에 서는 글 리포트는 112rem 부터 창을 105rem 까지 넓혀 본문 폭을 지킨다", async () => {
    const text = await show("performance", performanceBody, {
      title: "함수 탐구",
      facts: [{ label: "과목", value: "수학" }],
    });
    await within(text).findByRole("region", { name: "요약" });
    expect(text.className).toContain(
      "min-[112rem]:max-w-[min(105rem,calc(100vw-4rem))]",
    );
    expect(text.className).toContain("sm:max-w-[min(90rem,calc(100vw-4rem))]");
    cleanup();

    const doc = await show(
      "growth",
      {
        service: "growth",
        title: "성장설계 리포트",
        report: {
          narrative: { theme: "생명과학 탐구", subthemes: null, stage: "탐색" },
          overview: [],
          sections: [],
          omitted: null,
          excludedSectionIds: [],
        },
      },
      { title: "다른 제목", facts: [] },
    );
    await within(doc).findByRole("region", { name: "요약" });
    expect(doc.className).not.toContain("min-[112rem]:max-w");
  });

  it("오른쪽 목차는 90rem 이상에서, 왼쪽 요약 칸은 112rem 이상에서만 옆에 놓고 그 사이는 요약을 본문 위에 둔다", async () => {
    const viewer = await show("performance", performanceBody, {
      title: "함수 탐구",
      facts: [{ label: "과목", value: "수학" }],
    });
    const notes = await within(viewer).findByRole("region", { name: "요약" });
    const grid = viewer.querySelector("[data-measure]")?.parentElement;
    expect(grid?.className).toContain(
      "min-[90rem]:grid-cols-[minmax(0,1fr)_14rem]",
    );
    expect(grid?.className).toContain(
      "min-[112rem]:grid-cols-[15rem_minmax(0,1fr)_14rem]",
    );
    expect(grid?.className).not.toMatch(/(^| )(lg|xl):/);
    expect(notes.className).toContain("min-[90rem]:col-span-2");
    expect(notes.className).toContain("min-[112rem]:col-span-1");
    expect(notes.className).not.toContain("min-[90rem]:col-start");
    const body = viewer.querySelector("[data-measure]");
    expect(body?.className).toContain("min-[90rem]:col-start-1");
    expect(body?.className).toContain("min-[112rem]:col-start-2");
  });

  it("요약 묶음은 휴대폰에서 두 칸, sm 부터 내용 폭만큼 한 줄로 늘어놓고 묶음 아래에 가는 선을 두며 112rem 이상에서는 세로 목록이다", async () => {
    const viewer = await show("performance", performanceBody, {
      title: "함수 탐구",
      facts: [{ label: "과목", value: "수학" }],
    });
    const notes = await within(viewer).findByRole("region", { name: "요약" });
    const list = notes.querySelector("dl")?.className ?? "";
    expect(list).toContain("grid-cols-2");
    for (const c of ["sm:flex", "sm:flex-wrap", "sm:gap-x-12"]) {
      expect(list).toContain(c);
    }
    expect(list).toContain("min-[112rem]:grid");
    expect(list).toContain("min-[112rem]:grid-cols-1");
    // 묶음 아래 가는 선은 넓은 화면의 세로 목록(짝마다 선)에서 짝 선으로 바뀐다.
    expect(notes.className).toContain("border-b border-line");
    expect(notes.className).toContain("min-[112rem]:border-b-0");
    const pair = notes.querySelector("dl > div")?.className ?? "";
    expect(pair).not.toMatch(/(^| )border-b( |$)/);
    expect(pair).toContain("min-[112rem]:border-b");
  });

  it("설계된 문서(성장설계)는 요약을 어느 폭에서도 본문 위에 두고 글 리포트만 112rem 부터 왼쪽 칸에 둔다", async () => {
    const facts = [{ label: "상태", value: "완료" }];
    const growth = await show(
      "growth",
      {
        service: "growth",
        title: "성장설계 리포트",
        report: {
          narrative: { theme: "생명과학 탐구", subthemes: null, stage: "탐색" },
          overview: [],
          sections: [],
          omitted: null,
          excludedSectionIds: [],
        },
      },
      { title: "다른 제목", facts },
    );
    await within(growth).findByRole("region", { name: "요약" });
    expect(
      growth.querySelector("section[aria-label='요약']")?.outerHTML,
    ).not.toContain("112rem");
    expect(
      growth.querySelector("[data-measure]")?.parentElement?.className,
    ).not.toContain("112rem");
    cleanup();

    const text = await show("performance", performanceBody, {
      title: "함수 탐구",
      facts,
    });
    const notes = await within(text).findByRole("region", { name: "요약" });
    expect(notes.className).toContain("min-[112rem]:col-start-1");
  });

  it("학습진단은 요약 칸 없이 본문이 목차 칸까지 창 폭을 다 쓴다", async () => {
    const payload = JSON.parse(
      JSON.stringify(
        scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT),
      ),
    );
    const viewer = await show("diagnosis", diagnosisBody(payload), {
      title: "학습진단",
      facts: [{ label: "상태", value: "완료" }],
    });
    await within(viewer).findAllByText(payload.pages.p1.title);
    expect(within(viewer).queryByRole("region", { name: "요약" })).toBeNull();
    const grid = viewer.querySelector("[data-measure]")?.parentElement;
    // 1440 에서 창 안쪽 폭 86rem 에 목차 칸 12rem 과 간격을 빼고도 A4 시트(70rem)가 들어간다.
    expect(grid?.className).toContain(
      "min-[90rem]:grid-cols-[minmax(0,1fr)_12rem]",
    );
    // 세로 스크롤바 폭(약 1rem)이 들어와도 모자라지 않게 간격도 줄인다.
    expect(grid?.className).toContain("min-[90rem]:gap-x-4");
    expect(grid?.className).not.toContain("15rem_");
  });
});

describe("ReportViewer 학습진단 PDF 저장 상태", () => {
  it("저장을 누르면 보내는 동안 단추를 끈다", async () => {
    pdf.token.mockResolvedValue("tok");
    const payload = JSON.parse(
      JSON.stringify(
        scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT),
      ),
    );
    const viewer = await show("diagnosis", diagnosisBody(payload));
    await within(viewer).findAllByText(payload.pages.p1.title);
    const save = within(viewer).getByRole("button", { name: "PDF 저장" });
    fireEvent.click(save);
    expect(save).toBeDisabled();
    await waitFor(() => expect(pdf.download).toHaveBeenCalledTimes(1));
  });
});
