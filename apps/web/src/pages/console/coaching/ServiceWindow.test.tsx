// W9a 서비스 상세 창과 W9b 리포트 보기 전용. 창은 한 번에 하나, 리포트에는 워터마크가 있고 인쇄와 내려받기가 없다.

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));
vi.mock("@/pages/console/useIdleLogout", () => ({ useIdleLogout: vi.fn() }));

import ConsoleGate from "@/pages/console/ConsoleGate";
import ConsoleLayout from "@/pages/console/ConsoleLayout";
import CoachingPage from "@/pages/console/coaching/CoachingPage";
import ReportViewer from "@/pages/console/coaching/ReportViewer";
import ServiceWindow from "@/pages/console/coaching/ServiceWindow";
import type { Coaching } from "@/pages/console/coaching/types";
import {
  type ApiHandler,
  homeroomMe,
  problem,
  renderRoutes,
  stubApi,
} from "@/pages/console/testUtils";

const routes = [
  {
    path: "/teacher",
    Component: ConsoleGate,
    children: [
      {
        Component: ConsoleLayout,
        children: [{ path: "coaching", Component: CoachingPage }],
      },
    ],
  },
];

const using = {
  diagnosis: "using",
  goal: "using",
  growth: "using",
  performance: "using",
  selfeval: "using",
  inquiry: "using",
} as const;

const coaching = {
  student: {
    id: "s1",
    name: "김서연",
    grade: "고2",
    groupName: null,
    className: "3",
    number: 1,
    homeroomName: "박지훈",
    lastSeenAt: null,
    servicesUsed: 6,
    services: using,
    targets: null,
  },
  verdicts: {
    execution: { level: "caution" },
    learning: { level: "caution" },
    linkage: { level: "caution" },
  },
  signal: "caution",
  signalSubLine: "실행 주의, 학습역량 주의, 연계 주의",
  goalWeek: null,
  diagnosisUrgency: null,
  coachingType: { code: "F1", name: "연결 보강" },
  summary: "요약",
  axes: [],
  highlights: { strongest: null, weakest: null },
  competencies: [],
  text: {
    priorityTask: null,
    points: [],
    gradeInputCheck: null,
    competencyGap: null,
    strengths: [],
    weaknesses: [],
    careerPlan: null,
    studyMethods: [],
    goalOpinion: null,
  },
  serviceCards: [
    {
      service: "diagnosis",
      name: "학습진단",
      state: "using",
      chip: "진단 완료",
      tone: "neutral",
      value: "긴급도 보통",
      detail: "",
    },
    {
      service: "goal",
      name: "목표관리",
      state: "using",
      chip: "주의",
      tone: "warning",
      value: "달성율 72%",
      detail: "",
    },
  ],
} as unknown as Coaching;

const goalDetail = {
  detail: {
    service: "goal",
    title: "목표관리 상세",
    metrics: [{ label: "최소 목표시간 충족", value: "4일 / 6일" }],
    table: {
      heading: "최근 14일 일별 기록",
      columns: ["날짜", "요일"],
      rows: [["11.02", "월"]],
    },
    points: ["목표시간 달성율 72%"],
  },
};

const bar = (
  group: "execution" | "readiness",
  name: string,
  score: number,
  status: string,
) => ({
  group,
  name,
  score,
  status,
  firstStep: `${name} 전략`,
  ...(group === "execution" && { target: 75 }),
});
const diagnosisDetail = {
  detail: {
    service: "diagnosis",
    title: "학습진단 상세",
    metrics: [
      {
        label: "학습 실행 역량(6영역 평균)",
        value: "62점",
        sub: "직전 진단 58점",
      },
      { label: "학교생활 준비도", value: "71점", sub: "직전 진단 69점" },
      { label: "학습진단 긴급도", value: "보통", sub: "40점 미만 영역 0개" },
    ],
    table: null,
    points: [],
    summary: "학교 유형 일반고. 가장 시급한 영역 계획 설계 60점, 목표까지 15점",
    bars: [
      ...["가", "나", "다", "라", "마", "바"].map((n, i) =>
        bar("execution", `실행${n}`, 60 + i, "보통"),
      ),
      ...["가", "나", "다", "라", "마", "바"].map((n, i) =>
        bar("readiness", `준비${n}`, 70 + i, "양호"),
      ),
    ],
    secondTable: {
      heading: "학습 실행 역량 우선순위",
      columns: ["순위", "영역", "점수", "상태", "먼저 할 것"],
      rows: [["1순위", "실행가", "60점", "보통", "실행가 전략"]],
    },
  },
};

function render(over: Record<string, ApiHandler> = {}) {
  return stubApi({
    "GET /api/console/me": { body: homeroomMe },
    "GET /api/console/coaching/students": {
      body: {
        students: [
          {
            studentId: "s1",
            name: "김서연",
            grade: "고2",
            groupName: null,
            classId: "c3",
            className: "3",
            number: 1,
            usesDiagnosis: true,
            usesGoal: true,
          },
        ],
        defaultStudentId: "s1",
      },
    },
    "GET /api/console/coaching?studentId=s1": { body: coaching },
    "GET /api/console/memos?studentId=s1": { body: { memos: [] } },
    "GET /api/console/coaching/service?studentId=s1&service=goal": {
      body: goalDetail,
    },
    "GET /api/console/coaching/service?studentId=s1&service=diagnosis": {
      body: diagnosisDetail,
    },
    ...over,
  });
}

beforeEach(() => {
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u" }, access_token: "tok" } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const openGoal = async () => {
  renderRoutes(routes, "/teacher/coaching?studentId=s1");
  const buttons = await screen.findAllByRole("button", {
    name: "상세 창 열기",
  });
  fireEvent.click(buttons[1] as HTMLElement);
  return screen.findByRole("dialog");
};

describe("W9a 서비스 상세 창", () => {
  it("상세 창 열기를 누르면 그 서비스의 지표와 표와 상담 포인트를 보인다", async () => {
    render();

    const dialog = await openGoal();

    expect(await within(dialog).findByText("목표관리 상세")).toBeTruthy();
    expect(within(dialog).getByText("최소 목표시간 충족")).toBeTruthy();
    expect(within(dialog).getByText("4일 / 6일")).toBeTruthy();
    expect(within(dialog).getByText("최근 14일 일별 기록")).toBeTruthy();
    expect(within(dialog).getByText("11.02")).toBeTruthy();
    expect(within(dialog).getByText("목표시간 달성율 72%")).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "리포트 보기" }),
    ).toBeTruthy();
  });

  it("학습진단 창은 지표 세 칸과 요약과 12개 영역 줄과 우선순위 표를 그린다", async () => {
    render();
    renderRoutes(routes, "/teacher/coaching?studentId=s1");
    const buttons = await screen.findAllByRole("button", {
      name: "상세 창 열기",
    });
    fireEvent.click(buttons[0] as HTMLElement);
    const dialog = await screen.findByRole("dialog");

    expect(await within(dialog).findByText("직전 진단 58점")).toBeTruthy();
    expect(within(dialog).getByText("직전 진단 69점")).toBeTruthy();
    expect(within(dialog).getByText("40점 미만 영역 0개")).toBeTruthy();
    expect(within(dialog).getByText(/목표까지 15점/)).toBeTruthy();
    expect(within(dialog).getAllByTestId("area-bar")).toHaveLength(12);
    expect(within(dialog).getAllByTestId("target-line")).toHaveLength(6);
    const first = within(dialog).getAllByTestId("area-bar")[0] as HTMLElement;
    expect(within(first).getByTestId("target-line")).toBeTruthy();
    expect(within(first).getByText("먼저 할 것: 실행가 전략")).toBeTruthy();
    const last = within(dialog).getAllByTestId("area-bar")[11] as HTMLElement;
    expect(within(last).queryByTestId("target-line")).toBeNull();
    expect(within(dialog).getByText("학습 실행 역량 우선순위")).toBeTruthy();
    expect(within(dialog).getByText("1순위")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "닫기" })).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "리포트 보기" }),
    ).toBeTruthy();
  });

  it("목표관리 창은 목표대학 확률 안내를 보이고 학습진단 전용 칸은 그리지 않는다", async () => {
    render({
      "GET /api/console/coaching/service?studentId=s1&service=goal": {
        body: {
          detail: {
            ...goalDetail.detail,
            notice:
              "목표대학 확률은 합격 가능성 예측이 아니라 상담 참고 지표입니다",
          },
        },
      },
    });
    const dialog = await openGoal();

    expect(
      await within(dialog).findByText(
        "목표대학 확률은 합격 가능성 예측이 아니라 상담 참고 지표입니다",
      ),
    ).toBeTruthy();
    expect(within(dialog).queryAllByTestId("area-bar")).toHaveLength(0);
    expect(within(dialog).queryByText("학습 실행 역량 우선순위")).toBeNull();
  });

  it("확률 안내는 지표 바로 아래, 표와 상담 포인트보다 위에 놓인다", async () => {
    const notice =
      "목표대학 확률은 합격 가능성 예측이 아니라 상담 참고 지표입니다";
    render({
      "GET /api/console/coaching/service?studentId=s1&service=goal": {
        body: { detail: { ...goalDetail.detail, notice } },
      },
    });
    const dialog = await openGoal();

    const noticeEl = await within(dialog).findByText(notice);
    const metric = within(dialog).getByText("최소 목표시간 충족");
    const tableHeading = within(dialog).getByText("최근 14일 일별 기록");
    const points = within(dialog).getByText("상담 포인트");
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(metric.compareDocumentPosition(noticeEl) & follows).toBeTruthy();
    expect(
      noticeEl.compareDocumentPosition(tableHeading) & follows,
    ).toBeTruthy();
    expect(noticeEl.compareDocumentPosition(points) & follows).toBeTruthy();
  });

  it("닫기와 ESC 로 닫힌다", async () => {
    render();
    const dialog = await openGoal();

    fireEvent.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await openGoal();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("그 서비스에 기록이 없으면 오류가 아니라 작성한 내용이 없다고 알린다", async () => {
    render({
      "GET /api/console/coaching/service?studentId=s1&service=goal": problem(
        404,
        "SERVICE_NOT_USED",
        "이용 중인 서비스가 아닙니다.",
      ),
    });
    const dialog = await openGoal();
    expect(
      await within(dialog).findByText("아직 작성한 내용이 없어요"),
    ).toBeTruthy();
    expect(within(dialog).queryByText(/불러오지 못했어요/)).toBeNull();
  });

  it("창을 읽지 못하면 안내한다", async () => {
    render({
      "GET /api/console/coaching/service?studentId=s1&service=goal": problem(
        500,
        "INTERNAL_ERROR",
      ),
    });
    const dialog = await openGoal();
    expect(
      await within(dialog).findByText(
        "서비스 상세를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
  });
});

// 리포트 본문은 서비스마다 학생 화면 컴포넌트가 그린다(ReportViewer.test). 여기서는 상세 창에서 여는 흐름과 창 틀만 본다.
const REPORT = {
  service: "performance",
  title: "수행평가 리포트",
  design: null,
  evaluation: {
    score: null,
    summary: "",
    sections: [{ label: "보완할 점", text: "근거를 더 쓰세요" }],
  },
};

describe("W9b 리포트 보기 전용", () => {
  it("리포트 글에 워터마크를 두고 인쇄와 내려받기 버튼을 두지 않는다", async () => {
    render({
      "GET /api/console/coaching/report?studentId=s1&service=goal": {
        body: REPORT,
      },
    });
    const dialog = await openGoal();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "리포트 보기" }),
    );

    const viewer = await screen.findByRole("dialog", {
      name: "수행평가 리포트",
    });
    expect(
      within(viewer).getByRole("heading", { name: "보완할 점" }),
    ).toBeTruthy();
    expect(within(viewer).getByText("근거를 더 쓰세요")).toBeTruthy();
    expect(
      within(viewer).getAllByText(/박지훈.*열람 전용/).length,
    ).toBeGreaterThan(0);
    expect(
      within(viewer).queryByRole("button", {
        name: /인쇄|다운로드|내려받기|PDF/,
      }),
    ).toBeNull();
    expect(viewer.classList.contains("coaching-report-viewer")).toBe(true);
  });

  it("워터마크는 스크롤하지 않는 겹침 칸으로 창 전체 위에 깔려 글 길이와 상관없이 보이는 쪽을 덮는다", async () => {
    render({
      "GET /api/console/coaching/report?studentId=s1&service=goal": {
        body: REPORT,
      },
    });
    const dialog = await openGoal();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "리포트 보기" }),
    );
    const viewer = await screen.findByRole("dialog", {
      name: "수행평가 리포트",
    });
    const layer = (await within(viewer).findAllByText(/박지훈.*열람 전용/))[0]
      ?.parentElement as HTMLElement;
    const scroller = screen
      .getByText("근거를 더 쓰세요")
      .closest(".overflow-y-auto") as HTMLElement;
    expect(layer.classList.contains("absolute")).toBe(true);
    expect(layer.classList.contains("inset-0")).toBe(true);
    expect(layer.classList.contains("z-10")).toBe(true);
    expect(layer.classList.contains("pointer-events-none")).toBe(true);
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.querySelectorAll("span")).toHaveLength(6);
    expect(layer.parentElement).toBe(viewer);
    expect(scroller.parentElement).toBe(viewer);
    expect(scroller.contains(layer)).toBe(false);
  });

  it("리포트가 없으면 안내한다", async () => {
    render({
      "GET /api/console/coaching/report?studentId=s1&service=goal": problem(
        404,
        "NO_REPORT",
        "열람할 리포트가 없습니다.",
      ),
    });
    const dialog = await openGoal();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "리포트 보기" }),
    );

    expect(await screen.findByText("열람할 리포트가 없어요")).toBeTruthy();
  });

  it("리포트를 읽지 못하면 다시 시도하라고 안내한다", async () => {
    render({
      "GET /api/console/coaching/report?studentId=s1&service=goal": problem(
        500,
        "INTERNAL_ERROR",
      ),
    });
    const dialog = await openGoal();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "리포트 보기" }),
    );

    expect(
      await screen.findByText(
        "리포트를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
  });
});

const LONG = "z".repeat(200);

describe("긴 문구가 창 밖으로 넘치지 않는다", () => {
  it("서비스 상세 창 제목에 break-words 를 단다", async () => {
    stubApi({
      "GET /api/console/coaching/service?studentId=s1&service=goal": {
        body: { detail: { ...goalDetail.detail, title: `t${LONG}` } },
      },
    });
    renderRoutes(
      [
        {
          path: "/p",
          element: (
            <ServiceWindow studentId="s1" service="goal" onClose={vi.fn()} />
          ),
        },
      ],
      "/p",
    );

    const title = await screen.findByText(`t${LONG}`);
    expect(title.className).toContain("break-words");
  });

  it("서비스 상세의 지표 값, 보조 문구, 안내, 요약, 상담 포인트에 break-words 를 단다", async () => {
    stubApi({
      "GET /api/console/coaching/service?studentId=s1&service=goal": {
        body: {
          detail: {
            ...goalDetail.detail,
            metrics: [{ label: "지표", value: `v${LONG}`, sub: `s${LONG}` }],
            notice: `n${LONG}`,
            summary: `m${LONG}`,
            points: [`p${LONG}`],
          },
        },
      },
    });
    renderRoutes(
      [
        {
          path: "/p",
          element: (
            <ServiceWindow studentId="s1" service="goal" onClose={vi.fn()} />
          ),
        },
      ],
      "/p",
    );

    for (const prefix of ["v", "s", "n", "m", "p"]) {
      const el = await screen.findByText(`${prefix}${LONG}`);
      expect(el.className, prefix).toContain("break-words");
    }
  });

  it("리포트 제목에 break-words 를 단다", async () => {
    stubApi({
      "GET /api/console/coaching/report?studentId=s1&service=goal": {
        body: { ...REPORT, title: `t${LONG}` },
      },
    });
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

    const el = await screen.findByText(`t${LONG}`);
    expect(el.className).toContain("break-words");
  });
});

// 리포트 목록이 있는 네 서비스(수행평가, 심화탐구, 자기평가, 성장설계): 줄마다 오른쪽 '리포트 보기' 버튼이 그 줄의 리포트를 연다.
const performanceDetail = {
  detail: {
    service: "performance",
    title: "수행평가 상세",
    metrics: [{ label: "제출", value: "3건" }],
    table: {
      heading: "수행평가 목록",
      columns: ["과목", "제목", "상태", "점수"],
      rows: [
        ["수학", "함수 탐구", "피드백 완료", "80점"],
        ["영어", "에세이", "피드백 대기", ""],
        ["과학", "실험 보고", "피드백 대기", ""],
      ],
      rowReports: [
        { id: "p1", design: false, result: true },
        { id: "p2", design: false, result: false },
        { id: "p3", design: true, result: false },
      ],
    },
    points: [],
  },
};

const renderWindow = (service: string, over: Record<string, ApiHandler>) => {
  const calls = stubApi({
    "GET /api/console/me": { body: homeroomMe },
    ...over,
  });
  renderRoutes(
    [
      {
        path: "/p",
        element: (
          <ServiceWindow
            studentId="s1"
            service={service as "performance"}
            onClose={vi.fn()}
          />
        ),
      },
    ],
    "/p",
  );
  return calls;
};

describe("줄마다 리포트 보기", () => {
  it("리포트가 있는 줄에만 오른쪽 리포트 보기 버튼을 두고 아래쪽 단일 버튼은 없다", async () => {
    renderWindow("performance", {
      "GET /api/console/coaching/service?studentId=s1&service=performance": {
        body: performanceDetail,
      },
    });

    const rows = await screen.findAllByRole("row");
    // 머리글 줄 하나와 데이터 줄 셋
    expect(rows).toHaveLength(4);
    const button = (i: number) =>
      within(rows[i] as HTMLElement).queryByRole("button", {
        name: "리포트 보기",
      });
    expect(button(1)).toBeTruthy();
    expect(button(2)).toBeNull();
    expect(button(3)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "리포트 보기" })).toHaveLength(
      2,
    );
  });

  it("줄의 버튼은 그 줄의 id 로 리포트를 열고 가장 최근 리포트를 열지 않는다", async () => {
    const calls = renderWindow("performance", {
      "GET /api/console/coaching/service?studentId=s1&service=performance": {
        body: performanceDetail,
      },
      "GET /api/console/coaching/report?studentId=s1&service=performance&itemId=p3":
        {
          body: {
            service: "performance",
            title: "수행평가 리포트",
            design: { sections: [{ label: "주제", text: "과학 실험 설계" }] },
            evaluation: null,
          },
        },
    });
    const rows = await screen.findAllByRole("row");
    fireEvent.click(
      within(rows[3] as HTMLElement).getByRole("button", {
        name: "리포트 보기",
      }),
    );

    const viewer = await screen.findByRole("dialog", { name: "실험 보고" });
    expect(await within(viewer).findByText("과학 실험 설계")).toBeTruthy();
    expect(calls.map((c) => c.key)).toContain(
      "GET /api/console/coaching/report?studentId=s1&service=performance&itemId=p3",
    );
    expect(
      calls.some((c) =>
        c.key.endsWith("/report?studentId=s1&service=performance"),
      ),
    ).toBe(false);
  });

  it("줄에서 열면 그 줄의 제목을 창 제목으로, 제목을 뺀 칸을 정보 한 줄로 넘긴다", async () => {
    renderWindow("performance", {
      "GET /api/console/coaching/service?studentId=s1&service=performance": {
        body: performanceDetail,
      },
      "GET /api/console/coaching/report?studentId=s1&service=performance&itemId=p3":
        {
          body: {
            service: "performance",
            title: "수행평가 리포트",
            design: { sections: [{ label: "주제", text: "과학 실험 설계" }] },
            evaluation: null,
          },
        },
    });
    const rows = await screen.findAllByRole("row");
    fireEvent.click(
      within(rows[3] as HTMLElement).getByRole("button", {
        name: "리포트 보기",
      }),
    );

    const viewer = await screen.findByRole("dialog", { name: "실험 보고" });
    const meta = within(viewer).getByTestId("report-meta");
    expect(meta.textContent).toContain("과학");
    expect(meta.textContent).toContain("피드백 대기");
    // 점수 칸이 비어 있으면 그 정보는 만들지 않는다
    expect(meta.querySelectorAll("span")).toHaveLength(3);
  });

  it("리포트의 한쪽이 없으면 열고 없는 쪽에 없음 라벨을 보인다", async () => {
    renderWindow("performance", {
      "GET /api/console/coaching/service?studentId=s1&service=performance": {
        body: performanceDetail,
      },
      "GET /api/console/coaching/report?studentId=s1&service=performance&itemId=p3":
        {
          body: {
            service: "performance",
            title: "수행평가 리포트",
            design: { sections: [{ label: "주제", text: "과학 실험 설계" }] },
            evaluation: null,
          },
        },
    });
    const rows = await screen.findAllByRole("row");
    fireEvent.click(
      within(rows[3] as HTMLElement).getByRole("button", {
        name: "리포트 보기",
      }),
    );

    const viewer = await screen.findByRole("dialog", { name: "실험 보고" });
    expect(await within(viewer).findByText("결과 리포트 없음")).toBeTruthy();
    expect(within(viewer).queryByText("설계 리포트 없음")).toBeNull();
  });

  it.each([
    ["inquiry", "table"],
    ["selfeval", "table"],
    ["growth", "secondTable"],
  ] as const)(
    "%s 는 목록 줄마다 버튼이 있고 id 로 그 줄의 리포트를 연다",
    async (service, slot) => {
      const list = {
        heading: "목록",
        columns: ["가"],
        rows: [["첫째"], ["둘째"]],
        rowReports: [
          { id: "r1", result: true },
          { id: "r2", result: true },
        ],
      };
      const calls = renderWindow(service, {
        [`GET /api/console/coaching/service?studentId=s1&service=${service}`]: {
          body: {
            detail: {
              service,
              title: "상세",
              metrics: [],
              table: null,
              points: [],
              [slot]: list,
            },
          },
        },
      });
      const rows = await screen.findAllByRole("row");
      expect(
        screen.getAllByRole("button", { name: "리포트 보기" }),
      ).toHaveLength(2);
      fireEvent.click(
        within(rows[2] as HTMLElement).getByRole("button", {
          name: "리포트 보기",
        }),
      );
      await waitFor(() =>
        expect(calls.map((c) => c.key)).toContain(
          `GET /api/console/coaching/report?studentId=s1&service=${service}&itemId=r2`,
        ),
      );
    },
  );

  it("목표관리와 학습진단은 아래쪽 단일 리포트 보기 버튼을 그대로 둔다", async () => {
    renderWindow("goal", {
      "GET /api/console/coaching/service?studentId=s1&service=goal": {
        body: goalDetail,
      },
    });
    expect(
      await screen.findByRole("button", { name: "리포트 보기" }),
    ).toBeTruthy();
  });
});
