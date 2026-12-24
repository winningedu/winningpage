import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NaesinScoreFields } from "@/components/goal/onboarding/steps/Step4Naesin";

function renderPrior(grade: "m3" | "g1" | "g2") {
  render(
    <NaesinScoreFields
      grade={grade}
      naesin={{ lastExam: "", overall: "", priorNaesinGrade: "", exams: {} }}
      onLastExamChange={vi.fn()}
      onOverallChange={vi.fn()}
      onPriorNaesinGradeChange={vi.fn()}
      onGroupAvgChange={vi.fn()}
      onGroupSubjectsChange={vi.fn()}
    />,
  );
}

describe("NaesinScoreFields 이전 성적 칸의 예시", () => {
  it.each(["m3", "g1"] as const)("%s 원점수 칸은 85 다", (grade) => {
    renderPrior(grade);
    expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "85");
  });

  it("고2 등급 칸의 예시는 그대로다", () => {
    renderPrior("g2");
    expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "3.24");
  });
});
