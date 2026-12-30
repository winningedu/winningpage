import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ memberType: "student" }));
const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ session: { user: { id: "u1" } }, isReady: true }),
}));
vi.mock("@/lib/mypage/hooks", () => ({
  useMyProfile: () => ({
    data: { role: "user", member_type: state.memberType, name: "" },
    isError: false,
  }),
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";
import Overview from "@/premium/Overview";

const sheet = (patch: object = {}) => ({
  student: { name: "김하나", loginId: null, grade: null },
  dday: null,
  progress: {
    doneCount: 1,
    services: {
      diagnosis: "done",
      goal: "not_started",
      growth: "not_started",
      performance: "not_started",
      selfeval: "not_started",
      inquiry: "not_started",
    },
  },
  materials: { schoolYear: 2026, items: [] },
  ...patch,
});

const NO_CONSENT = "학습 기록은 학생의 선택 동의가 있을 때 볼 수 있어요";

let answer: ReturnType<typeof sheet>;

function renderScreen(url = "/premium/overview") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Overview />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

// 창 포커스 등으로 일어나는 재조회. 결과가 화면에 반영될 때까지 기다린다.
const refetch = (client: QueryClient) =>
  act(async () => {
    await client.refetchQueries();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const materialsLink = () => screen.getByRole("link", { name: "자료함" });

beforeEach(() => {
  state.memberType = "student";
  answer = sheet();
  mocks.get.mockReset().mockImplementation((url: string) =>
    url === "premium/children"
      ? {
          children: [
            { id: "child-1", name: "첫째" },
            { id: "child-2", name: "둘째" },
          ],
        }
      : answer,
  );
});

describe("프리미엄 학생종합현황표 화면", () => {
  it("학생에게 자기 표와 프리미엄 자료함 링크를 보인다", async () => {
    renderScreen();
    expect(await screen.findByText("완료 1/6")).toBeVisible();
    expect(materialsLink()).toHaveAttribute("href", "/premium/materials");
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/overview",
      expect.anything(),
    );
    expect(screen.queryByText(NO_CONSENT)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("학부모는 고른 자녀의 표를 보고, 자료함도 같은 자녀로 연다", async () => {
    state.memberType = "parent";
    renderScreen("/premium/overview?studentId=child-2");
    expect(await screen.findByText("완료 1/6")).toBeVisible();
    expect(screen.getByText("둘째 학부모")).toBeVisible();
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/overview?studentId=child-2",
      expect.anything(),
    );
    expect(materialsLink()).toHaveAttribute(
      "href",
      "/premium/materials?studentId=child-2",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("선택 동의가 없는 학부모에게는 빈 표 대신 안내 한 줄을 보인다", async () => {
    state.memberType = "parent";
    answer = sheet({ progress: undefined, materials: undefined });
    renderScreen();
    expect(await screen.findByText(NO_CONSENT)).toBeVisible();
    expect(screen.queryByText("서비스 진행")).toBeNull();
    expect(screen.queryByRole("link", { name: "자료함" })).toBeNull();
  });

  it("일부 구간만 받은 학부모에게는 받은 것만 보이고 이유를 적지 않는다", async () => {
    state.memberType = "parent";
    answer = sheet({ progress: undefined });
    renderScreen();
    expect(await screen.findByRole("link", { name: "자료함" })).toBeVisible();
    expect(screen.queryByText("서비스 진행")).toBeNull();
    expect(screen.queryByText(NO_CONSENT)).toBeNull();
  });

  it("거절되면 서버의 문구를 보인다", async () => {
    mocks.get.mockImplementation(() => {
      throw new ApiError({
        status: 403,
        code: "PREMIUM_NOT_MEMBER",
        detail: "볼 수 없는 학생이에요.",
      });
    });
    renderScreen();
    expect(
      await screen.findByRole("heading", { name: "볼 수 없는 학생이에요." }),
    ).toBeVisible();
  });
});

describe("재조회", () => {
  it("받은 뒤 종합현황표 재조회가 실패해도 화면은 그대로다", async () => {
    const client = renderScreen();
    await screen.findByText("완료 1/6");
    mocks.get.mockImplementation(() => {
      throw new ApiError({ status: 500, code: "ERROR", detail: "실패" });
    });
    await refetch(client);
    expect(screen.getByText("완료 1/6")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

const coaching = {
  summary: "6축 중 1축만 산출되었습니다.",
  priorityTask: "우선 과제는 학습진단 응시입니다.",
  strengths: [] as string[],
  weaknesses: [] as string[],
  careerPlan: null as { label: string; items: string[] }[] | null,
  studyMethods: [] as string[],
  axes: [
    {
      key: "execution",
      name: "학습 실행력",
      score: 62,
      status: "scored",
      missingServices: [],
    },
  ],
  highlights: {
    strongest: { name: "학습 실행력", score: 62 },
    weakest: null,
  },
  competencies: [
    {
      key: "community",
      name: "공동체역량",
      score: null,
      basisUsed: 0,
      basisTotal: 1,
    },
  ],
  serviceCards: [
    {
      service: "goal",
      name: "목표관리",
      state: "using",
      chip: "양호",
      tone: "success",
      value: "달성율 90%",
      detail: "연속 기록 3일",
    },
  ],
};

const SCORE_NOTICE =
  "점수와 목표대학 확률은 서비스 내부 기준이며 대학 평가, 합격 예측이 아닙니다";

describe("개인종합코칭 구역", () => {
  it("한줄 진단, 우선 과제, 5대 역량, 6축, 서비스별 요약과 점수 고지를 보인다", async () => {
    answer = sheet({ coaching });
    renderScreen();

    const area = within(
      await screen.findByRole("region", { name: "개인종합코칭" }),
    );
    expect(area.getByText(coaching.summary)).toBeVisible();
    expect(area.getByText(coaching.priorityTask)).toBeVisible();
    expect(
      area.getByRole("list", { name: "대학 평가 5대 역량" }),
    ).toHaveTextContent("공동체역량자료 없음근거 0/1");
    expect(
      area.getByRole("img", { name: "6축 종합 진단 레이더" }),
    ).toBeVisible();
    expect(area.getByText("달성율 90%")).toBeVisible();
    expect(area.getAllByText(SCORE_NOTICE)).toHaveLength(1);
    // 확률이 나오는 서비스별 요약 카드보다 뒤, 구역의 맨 끝이다.
    expect(
      screen.getByRole("region", { name: "개인종합코칭" }).lastElementChild,
    ).toHaveTextContent(SCORE_NOTICE);
  });

  it("서비스 카드에는 상세 창과 학생 계정 버튼, 상세 창 안내가 없다", async () => {
    answer = sheet({ coaching });
    renderScreen();

    await screen.findByRole("region", { name: "서비스별 요약" });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/상세 창/)).toBeNull();
  });

  it("응답에 코칭이 없으면 구역을 그리지 않는다", async () => {
    renderScreen();
    await screen.findByText("완료 1/6");

    expect(screen.queryByRole("region", { name: "개인종합코칭" })).toBeNull();
    expect(screen.queryByText(SCORE_NOTICE)).toBeNull();
  });

  it("강점, 보완, 향후 진로계획, 학습방법을 보이고 선생님용 고지는 없다", async () => {
    answer = sheet({
      coaching: {
        ...coaching,
        strengths: ["진로 연결도 80점"],
        weaknesses: ["계획 조정 필요"],
        careerPlan: [{ label: "우선 2주", items: ["가", "나"] }],
        studyMethods: ["오답 다시 풀기"],
      },
    });
    renderScreen();

    const area = within(
      await screen.findByRole("region", { name: "개인종합코칭" }),
    );
    for (const name of ["강점", "보완", "향후 진로계획", "학습방법"])
      expect(area.getByRole("heading", { name })).toBeVisible();
    expect(area.getByText("진로 연결도 80점")).toBeVisible();
    expect(area.getByText("계획 조정 필요")).toBeVisible();
    expect(area.getByRole("list", { name: "향후 진로계획" })).toHaveTextContent(
      "우선 2주가, 나",
    );
    expect(area.getByText("오답 다시 풀기")).toBeVisible();
    expect(area.queryByText(/선생님|학교생활기록부/)).toBeNull();
  });

  it("비어 있는 칸은 그리지 않는다", async () => {
    answer = sheet({ coaching });
    renderScreen();

    const area = within(
      await screen.findByRole("region", { name: "개인종합코칭" }),
    );
    for (const name of ["강점", "보완", "향후 진로계획", "학습방법"])
      expect(area.queryByRole("heading", { name })).toBeNull();
  });
});
