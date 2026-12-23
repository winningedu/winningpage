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
});
