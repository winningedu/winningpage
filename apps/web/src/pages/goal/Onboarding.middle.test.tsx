import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateGoalAdvice, submitGoalIntake } from "@/lib/goalApi";
import Onboarding from "@/pages/goal/Onboarding";

const GUIDE = "중학생은 성취등급이 아닌 원점수를 입력해 주세요";
const SCORE_LABEL = "중학교 내신 평균 원점수";

vi.mock("@/lib/goalApi", () => ({
  submitGoalIntake: vi.fn(),
  generateGoalAdvice: vi.fn(),
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({
    session: null,
    user: null,
    userId: null,
    isReady: true,
    didTimeout: false,
  }),
}));

// 대학 검색과 공부 시간은 학년과 무관해 저장소에 미리 채운다.
const FILLED = {
  upperUniversity: { university: "서울대", department: "경영학과" },
  lowerUniversity: { university: "연세대", department: "경영학과" },
  studyHours: { mon: 2 },
};

function seed(state: Record<string, unknown>) {
  window.sessionStorage.setItem(
    "goal-onboarding-flow",
    JSON.stringify({ ...FILLED, ...state }),
  );
}

function renderAt(step: number) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/app/goal/onboarding/step-${step}`]}>
        <Routes>
          <Route path="/app/goal/onboarding/:step" element={<Onboarding />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function choose(name: string) {
  fireEvent.click(screen.getByRole("radio", { name }));
}

function typeScore(value: string) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value } });
}

function submittedInput() {
  return vi.mocked(submitGoalIntake).mock.calls[0]?.[0];
}

describe("Onboarding 중학생", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.mocked(submitGoalIntake).mockReset();
    vi.mocked(submitGoalIntake).mockResolvedValue({
      kind: "validation-error",
      detail: "확인용",
    });
    vi.mocked(generateGoalAdvice).mockReset();
  });

  it.each([
    ["중학교 1학년", "m1"],
    ["중학교 2학년", "m2"],
    ["중학교 3학년", "m3"],
  ])("%s 은 원점수만 넣고 마지막 단계까지 간다", async (label, grade) => {
    seed({});
    renderAt(1);

    choose("중학교");
    choose(label);
    click("다음");
    click("다음");
    click("다음");

    expect(screen.getByText(GUIDE)).toBeInTheDocument();
    expect(screen.getByText(SCORE_LABEL)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "고1 1학기 중간" })).toBeNull();
    expect(screen.queryByRole("button", { name: "아직 없음" })).toBeNull();
    typeScore("87.5");
    click("다음");

    expect(screen.queryByRole("button", { name: "고1 3모" })).toBeNull();
    expect(screen.getByText(/정시 합격 확률은 0%/)).toBeInTheDocument();
    click("다음");
    click("다음");
    click("다음");

    await waitFor(() => expect(submitGoalIntake).toHaveBeenCalled());
    expect(submittedInput()).toMatchObject({
      schoolType: "middle",
      grade,
      naesin: { lastExam: "", priorNaesinGrade: "87.5", exams: {} },
      mockExam: { lastRound: "", rounds: {} },
    });
  });

  it("원점수가 0에서 100 밖이면 다음으로 못 간다", () => {
    seed({ schoolType: "middle", grade: "m2" });
    renderAt(4);

    typeScore("100.1");

    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("새로고침해도 학년과 원점수를 그대로 이어 간다", () => {
    seed({ schoolType: "middle", grade: "m2" });
    const first = renderAt(4);
    typeScore("91");
    first.unmount();

    renderAt(4);

    expect(screen.getByRole("textbox")).toHaveValue("91");
    expect(screen.getByText(GUIDE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음" })).toBeEnabled();
  });

  it("초등학교는 계속 준비 중이다", () => {
    renderAt(1);

    choose("초등학교");

    expect(screen.getByText("아직 준비 중이에요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });
});

describe("Onboarding 고등학교에서 중학교로 바꾸기", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.mocked(submitGoalIntake).mockReset();
    vi.mocked(submitGoalIntake).mockResolvedValue({
      kind: "validation-error",
      detail: "확인용",
    });
  });

  it("고등학교에서 고른 시험과 회차를 보내지 않는다", async () => {
    seed({
      schoolType: "general",
      grade: "g2",
      naesin: { lastExam: "g2_s1mid", overall: "2", priorNaesinGrade: "" },
      mockExam: { lastRound: "g1_mar", track: "과탐" },
    });
    renderAt(1);

    choose("중학교");
    choose("중학교 2학년");
    click("다음");
    click("다음");
    click("다음");
    typeScore("80");
    click("다음");
    click("다음");
    click("다음");
    click("다음");

    await waitFor(() => expect(submitGoalIntake).toHaveBeenCalled());
    expect(submittedInput()).toMatchObject({
      naesin: { lastExam: "", priorNaesinGrade: "80" },
      mockExam: { lastRound: "" },
    });
  });
});
