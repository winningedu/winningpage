// 중학생 성적 관리: 원점수 입력, 점수 표시, 모의고사 추가 없음.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Grades from "@/pages/goal/Grades";

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "student-1" }),
}));

const api = vi.hoisted(() => ({
  fetchGoalStudent: vi.fn(),
  fetchGoalGrades: vi.fn(),
  addGoalGrade: vi.fn(),
  updateGoalGrade: vi.fn(),
  deleteGoalGrade: vi.fn(),
}));
vi.mock("@/lib/goalApi", () => api);

const MIDDLE = { schoolType: "중학교", grade: "중3" };

function mockStudent({
  profile = MIDDLE,
  scores = {},
  naesinInput = null as object | null,
  naesinRecords = [] as object[],
} = {}) {
  api.fetchGoalStudent.mockResolvedValue({
    kind: "onboarded",
    student: {
      timeZone: "Asia/Seoul",
      profile,
      targets: { min: { naesinCut: 2.5 }, ideal: {} },
      scores,
      naesinInput,
      mockInput: null,
    },
  });
  api.fetchGoalGrades.mockResolvedValue({
    kind: "ok",
    naesinRecords,
    mockRecords: [],
  });
}

function renderGrades() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Grades />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const tableOf = async (title: RegExp) =>
  (await screen.findByText(title)).closest("div.rounded-2xl") as HTMLElement;

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
});

describe("Grades 중학생 입력", () => {
  it("내신 회차 추가는 원점수 칸이다", async () => {
    mockStudent();
    renderGrades();
    const table = await tableOf(/^내신・/);
    fireEvent.click(within(table).getByRole("button", { name: "+ 회차 추가" }));
    expect(await screen.findByLabelText("역사")).toBeInTheDocument();
  });

  it("모의고사 표에는 회차 추가가 없다", async () => {
    mockStudent();
    renderGrades();
    const table = await tableOf(/^모의고사・/);
    expect(within(table).queryByRole("button", { name: /추가/ })).toBeNull();
    expect(table).not.toHaveTextContent("추가해보세요");
  });

  it("고등학생은 모의고사 회차 추가가 있다", async () => {
    mockStudent({ profile: { schoolType: "일반고", grade: "고1" } });
    renderGrades();
    const table = await tableOf(/^모의고사・/);
    expect(
      within(table).getByRole("button", { name: "+ 회차 추가" }),
    ).toBeInTheDocument();
  });
});

const raw = (term: string, enteredAt: string, value: number) => ({
  term,
  enteredAt,
  value,
  unit: "raw",
});

const kpiCard = async () =>
  (await screen.findByText("내신", { selector: "span" })).closest(
    "div.rounded-xl",
  ) as HTMLElement;

describe("Grades 중학생 점수 표시", () => {
  const baseline = {
    scores: { convertedGrade: 4.78 },
    naesinInput: { priorNaesinGrade: "80" },
  };

  it("시작할 때 넣은 원점수를 카드와 표에 점수로 보인다", async () => {
    mockStudent(baseline);
    renderGrades();
    const table = await tableOf(/^내신・/);
    expect(table).toHaveTextContent("내신・회차별 점수");
    expect(
      within(table).getByRole("row", { name: /설문 입력/ }),
    ).toHaveTextContent("80점");
    expect(await kpiCard()).toHaveTextContent("80점");
  });

  it("최소 목표와 비교하는 카드는 환산 등급을 붙인다", async () => {
    mockStudent(baseline);
    renderGrades();
    expect(await kpiCard()).toHaveTextContent("80점 (9등급제 환산 4.78등급)");
  });

  it("목표까지 남은 거리는 환산 등급으로 잰다", async () => {
    mockStudent(baseline);
    renderGrades();
    expect(await kpiCard()).toHaveTextContent("목표까지 2.3");
  });

  it("원점수는 점수가 오르면 좋아진 것이다", async () => {
    mockStudent({
      ...baseline,
      naesinRecords: [
        raw("1학기 중간", "2026-04-01", 70),
        raw("1학기 기말", "2026-07-01", 85),
      ],
    });
    renderGrades();
    const card = await kpiCard();
    expect(card).toHaveTextContent("85점");
    expect(card).toHaveTextContent("▲15");
    const row = within(await tableOf(/^내신・/)).getByRole("row", {
      name: /1학기 기말/,
    });
    expect(row).toHaveTextContent("85점");
    expect(within(row).getByText("15.00")).toHaveClass(
      "bg-goal-insight-success",
    );
  });

  it("점수와 등급 기록 사이에는 증감이 없다", async () => {
    mockStudent({
      profile: { schoolType: "일반고", grade: "고1" },
      scores: { convertedGrade: 4.78 },
      naesinRecords: [
        raw("중3 2학기", "2025-12-01", 85),
        { term: "1학기 중간", enteredAt: "2026-04-01", value: 3 },
      ],
    });
    renderGrades();
    expect(await kpiCard()).not.toHaveTextContent("▲");
    const table = await tableOf(/^내신・/);
    expect(table).not.toHaveTextContent("▲");
    expect(table).not.toHaveTextContent("▼");
  });
});

describe("Grades 내신 표의 과목 칸", () => {
  const scored = {
    ...raw("중3 2학기", "2025-12-01", 80),
    subjects: {
      korean: 81,
      math: 82,
      english: 83,
      social_history: 84,
      science: 85,
      history: 86,
    },
  };
  const cellTexts = (row: HTMLElement) =>
    within(row)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
  const headers = (table: HTMLElement) =>
    within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent);

  it("중학생 표는 중학교 여섯 과목을 점수로 보인다", async () => {
    mockStudent({ naesinRecords: [scored] });
    renderGrades();
    const table = await tableOf(/^내신・/);
    expect(headers(table)).toEqual([
      "회차",
      "국어",
      "수학",
      "영어",
      "사회",
      "과학",
      "역사",
      "평균",
    ]);
    expect(
      cellTexts(within(table).getByRole("row", { name: /중3 2학기/ })),
    ).toEqual([
      "중3 2학기",
      "81점",
      "82점",
      "83점",
      "84점",
      "85점",
      "86점",
      "80점",
    ]);
  });

  it("고1 표는 칸을 그대로 두고 지난 원점수에 점을 붙인다", async () => {
    mockStudent({
      profile: { schoolType: "일반고", grade: "고1" },
      naesinRecords: [
        scored,
        {
          term: "1학기 중간",
          enteredAt: "2026-04-01",
          value: 3,
          subjects: { korean: 2, math: 3, english: 4, science: 3 },
        },
      ],
    });
    renderGrades();
    const table = await tableOf(/^내신・/);
    expect(headers(table)).toEqual([
      "회차",
      "국어",
      "수학",
      "영어",
      "탐구",
      "평균",
    ]);
    expect(
      cellTexts(within(table).getByRole("row", { name: /중3 2학기/ })),
    ).toEqual(["중3 2학기", "81점", "82점", "83점", "85점", "80점"]);
    expect(
      cellTexts(within(table).getByRole("row", { name: /1학기 중간/ })),
    ).toEqual(["1학기 중간", "2", "3", "4", "3", "3"]);
  });
});
