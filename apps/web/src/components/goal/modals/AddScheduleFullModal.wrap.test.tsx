import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AddScheduleFullModal from "@/components/goal/modals/AddScheduleFullModal";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

vi.mock("@/lib/goalApi", () => ({
  createGoalSchedule: vi.fn(async () => ({
    kind: "validation-error",
    detail: LONG,
  })),
  updateGoalSchedule: vi.fn(),
  deleteGoalSchedule: vi.fn(),
}));

describe("AddScheduleFullModal 서버 오류 줄바꿈", () => {
  it("검증 오류 문구가 break-words 다", async () => {
    render(
      <AddScheduleFullModal
        open
        onClose={() => {}}
        initial={{
          scheduleType: "exam",
          title: "중간고사",
          dueDate: "2026-12-01",
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "일정 저장하기" }));

    expect(await screen.findByText(LONG)).toHaveClass("break-words");
  });
});
