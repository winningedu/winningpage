// 내 정보 수정(#내신·모의고사) — QA 2차 시트 행25・31・32.
// TargetUniversity.test.tsx와 같은 mock 패턴(모듈 경계 mock + 실제 QueryClient).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Profile from "@/pages/goal/Profile";

const mockFetchGoalStudent = vi.fn();
const mockSubmitGoalIntakeUpdate = vi.fn();

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "student-1" }),
}));

vi.mock("@/lib/goalApi", () => ({
  fetchGoalStudent: (...args: unknown[]) => mockFetchGoalStudent(...args),
  submitGoalIntakeUpdate: (...args: unknown[]) =>
    mockSubmitGoalIntakeUpdate(...args),
}));

function baseStudent(overrides: Record<string, unknown> = {}) {
  return {
    onboarded: true,
    status: "active",
    profile: {
      name: "학생",
      schoolType: "일반고",
      grade: "고3",
      schoolCutType: "normal",
    },
    targets: {
      ideal: {
        university: "서울대",
        department: "경영학과",
        naesinCut: 1.5,
        jungsiCut: 90,
      },
      min: {
        university: "연세대",
        department: "경영학과",
        naesinCut: 2.5,
        jungsiCut: 80,
      },
    },
    scores: {
      currentScore: 2,
      convertedGrade: 2,
      currentMogo: 0,
      remainNaesin: 4,
      remainMogo: 14,
      lastNaesinExam: "고3 1학기 중간",
      lastMogoExam: "",
    },
    baseProbs: {
      idealSusi: 30,
      idealJungsi: null,
      minSusi: 60,
      minJungsi: null,
    },
    rates: {
      idealSusiBonus: 0,
      idealJungsiBonus: 0,
      minSusiBonus: 0,
      minJungsiBonus: 0,
    },
    cumulativeBonus: { idealSusi: 0, idealJungsi: 0, minSusi: 0, minJungsi: 0 },
    probs: { idealSusi: 30, idealJungsi: null, minSusi: 60, minJungsi: null },
    weeklySchedule: {},
    weekIdeal: 20,
    weekMin: 15,
    actualStartDate: "2026-09-01",
    recordCount: 0,
    lastRecordDate: null,
    jungsiAvailable: false,
    probabilityHistory: [],
    recentAvgStudyHours: null,
    targetInput: {
      ideal: { university: "서울대", department: "경영학과" },
      min: { university: "연세대", department: "경영학과" },
    },
    naesinInput: {
      lastExam: "g3_s1mid",
      scale: 9,
      overall: 2,
      exams: {},
      groupAverages: {},
    },
    mockInput: { lastRound: "", track: "", rounds: {} },
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Profile />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** "수정" 버튼 목록에서 index번째 버튼을 안전하게 꺼낸다(noNonNullAssertion 회피). */
function getEditButton(editButtons: HTMLElement[], index: number): HTMLElement {
  const button = editButtons[index];
  expect(button).toBeDefined();
  if (!button) throw new Error(`"수정" 버튼[${index}]을 찾지 못했다`);
  return button;
}

describe("Profile 내신 섹션", () => {
  beforeEach(() => {
    mockFetchGoalStudent.mockReset();
    mockSubmitGoalIntakeUpdate.mockReset();
    mockFetchGoalStudent.mockResolvedValue({
      kind: "onboarded",
      student: baseStudent(),
    });
  });

  it("최근 시험 요약을 읽기 전용으로 보여준다", async () => {
    renderPage();
    expect(await screen.findByText(/고3 1학기 중간/)).toBeInTheDocument();
  });

  it("내신 섹션 '수정'을 누르면 시험 선택 버튼이 나타난다", async () => {
    renderPage();

    const editButtons = await screen.findAllByRole("button", { name: "수정" });
    fireEvent.click(getEditButton(editButtons, 0));

    expect(
      await screen.findByRole("button", { name: "고3 1학기 중간" }),
    ).toBeInTheDocument();
  });

  it("저장된 내신 exams가 배열 형식이어도 과목군 평균을 편집 폼에 그대로 복원한다", async () => {
    mockFetchGoalStudent.mockResolvedValue({
      kind: "onboarded",
      student: baseStudent({
        naesinInput: {
          lastExam: "g3_s1mid",
          scale: 9,
          overall: 2,
          exams: [
            {
              key: "g3_s1mid",
              groups: { korean: { avg: 1.5, subjects: [] } },
            },
          ],
          groupAverages: { korean: 1.5 },
        },
      }),
    });
    renderPage();

    const editButtons = await screen.findAllByRole("button", { name: "수정" });
    fireEvent.click(getEditButton(editButtons, 0));
    await screen.findByRole("button", { name: "고3 1학기 중간" });

    expect(await screen.findByDisplayValue("1.5")).toBeInTheDocument();
  });

  it("내신 저장을 누르면 section:'naesin'으로 서버에 저장 요청한다", async () => {
    mockSubmitGoalIntakeUpdate.mockResolvedValue({
      kind: "success",
      student: baseStudent(),
    });
    renderPage();

    const editButtons = await screen.findAllByRole("button", { name: "수정" });
    fireEvent.click(getEditButton(editButtons, 0));
    await screen.findByRole("button", { name: "고3 1학기 중간" });

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => {
      expect(mockSubmitGoalIntakeUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          section: "naesin",
          naesin: expect.objectContaining({
            lastExam: "g3_s1mid",
            overall: "2",
          }),
        }),
      );
    });
  });
});

describe("Profile 모의고사 섹션", () => {
  beforeEach(() => {
    mockFetchGoalStudent.mockReset();
    mockSubmitGoalIntakeUpdate.mockReset();
    mockFetchGoalStudent.mockResolvedValue({
      kind: "onboarded",
      student: baseStudent(),
    });
  });

  it("모의고사 섹션 '수정'을 누르면 회차 선택 버튼이 나타난다", async () => {
    renderPage();

    const editButtons = await screen.findAllByRole("button", { name: "수정" });
    fireEvent.click(getEditButton(editButtons, 1));

    expect(
      await screen.findByRole("button", { name: "고3 3모" }),
    ).toBeInTheDocument();
  });

  it("모의고사 저장을 누르면 section:'mock'으로 서버에 저장 요청한다", async () => {
    mockSubmitGoalIntakeUpdate.mockResolvedValue({
      kind: "success",
      student: baseStudent(),
    });
    renderPage();

    const editButtons = await screen.findAllByRole("button", { name: "수정" });
    fireEvent.click(getEditButton(editButtons, 1));
    await screen.findByRole("button", { name: "고3 3모" });

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => {
      expect(mockSubmitGoalIntakeUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          section: "mock",
          mockExam: expect.objectContaining({ lastRound: "" }),
        }),
      );
    });
  });
});

describe("Profile 목표 대학 카드", () => {
  beforeEach(() => {
    mockFetchGoalStudent.mockReset();
    mockSubmitGoalIntakeUpdate.mockReset();
  });

  it("현재 목표 대학 요약과 변경 링크를 보여준다", async () => {
    mockFetchGoalStudent.mockResolvedValue({
      kind: "onboarded",
      student: baseStudent(),
    });
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "목표 대학" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/서울대 경영학과/)).toBeInTheDocument();
    expect(screen.getByText(/연세대 경영학과/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "변경" })).toHaveAttribute(
      "href",
      "/app/goal/target-university",
    );
  });

  it("목표 대학 데이터가 없으면 안내 문구를 보여준다", async () => {
    mockFetchGoalStudent.mockResolvedValue({
      kind: "onboarded",
      student: baseStudent({
        targets: {
          ideal: { university: "", department: "" },
          min: { university: "", department: "" },
        },
      }),
    });
    renderPage();

    expect(
      await screen.findByText("아직 설정하지 않았어요"),
    ).toBeInTheDocument();
  });
});

describe("Profile 중학생", () => {
  beforeEach(() => {
    mockFetchGoalStudent.mockReset();
    mockSubmitGoalIntakeUpdate.mockReset();
    mockSubmitGoalIntakeUpdate.mockResolvedValue({ kind: "success" });
  });

  it.each(["중1", "중2", "중3"])(
    "%s 내신 수정은 원점수 칸만 보이고 그대로 저장한다",
    async (grade) => {
      mockFetchGoalStudent.mockResolvedValue({
        kind: "onboarded",
        student: baseStudent({
          profile: { name: "학생", schoolType: "중학교", grade },
          naesinInput: {
            lastExam: "",
            overall: null,
            priorNaesinGrade: 85,
            exams: [],
          },
        }),
      });
      renderPage();

      const editButtons = await screen.findAllByRole("button", {
        name: "수정",
      });
      fireEvent.click(getEditButton(editButtons, 0));

      expect(
        screen.getByText("중학생은 성취등급이 아닌 원점수를 입력해 주세요"),
      ).toBeDefined();
      expect(
        screen.queryByRole("button", { name: "고1 1학기 중간" }),
      ).toBeNull();
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "92" },
      });
      fireEvent.click(screen.getByRole("button", { name: "저장" }));

      await waitFor(() =>
        expect(mockSubmitGoalIntakeUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            section: "naesin",
            naesin: expect.objectContaining({
              lastExam: "",
              priorNaesinGrade: "92",
            }),
          }),
        ),
      );
    },
  );

  it("모의고사 수정은 '없음'만 고를 수 있다", async () => {
    mockFetchGoalStudent.mockResolvedValue({
      kind: "onboarded",
      student: baseStudent({
        profile: { name: "학생", schoolType: "중학교", grade: "중2" },
      }),
    });
    renderPage();

    const editButtons = await screen.findAllByRole("button", { name: "수정" });
    fireEvent.click(getEditButton(editButtons, 1));

    expect(screen.getByRole("button", { name: "없음" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "고1 3모" })).toBeNull();
  });
});

describe("Profile 원점수 요약", () => {
  beforeEach(() => {
    mockFetchGoalStudent.mockReset();
  });

  function mockScoreStudent(
    schoolType: string,
    grade: string,
    priorNaesinGrade: string,
  ) {
    mockFetchGoalStudent.mockResolvedValue({
      kind: "onboarded",
      student: baseStudent({
        profile: {
          name: "학생",
          schoolType,
          grade,
          schoolCutType: "normal",
        },
        scores: { convertedGrade: 4.78, lastNaesinExam: "" },
        naesinInput: { lastExam: "", priorNaesinGrade },
      }),
    });
  }

  it.each([
    ["중학교", "중3", "80"],
    ["일반고", "고1", "85"],
  ])("%s %s 은 넣은 점수를 보인다", async (schoolType, grade, score) => {
    mockScoreStudent(schoolType, grade, score);
    renderPage();
    expect(await screen.findByText(`평균 ${score}점`)).toBeInTheDocument();
    expect(screen.queryByText("아직 입력한 내신 성적이 없습니다.")).toBeNull();
  });

  it("고2 는 그대로 입력한 성적이 없다고 한다", async () => {
    mockScoreStudent("일반고", "고2", "3");
    renderPage();
    expect(
      await screen.findByText("아직 입력한 내신 성적이 없습니다."),
    ).toBeInTheDocument();
  });
});
