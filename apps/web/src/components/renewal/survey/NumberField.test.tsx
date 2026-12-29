import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  MockGradesField,
  NumberField,
  SubjectGradesField,
} from "@/components/renewal/survey/GradeFields";

afterEach(cleanup);

describe("NumberField 글자 크기 (QA 2026-11-26 6-2)", () => {
  it("데스크톱에서도 16px 아래로 작아지지 않는다(ui/input 의 md:text-sm 을 덮는다)", () => {
    render(
      <NumberField title="6번" q4={1} value="1.5" onChange={() => undefined} />,
    );
    const input = screen.getByLabelText("6번");
    expect(input).toHaveClass(
      "h-11",
      "text-app-card-title",
      "md:text-app-card-title",
      "text-ink-title",
    );
    expect(input).not.toHaveClass("md:text-sm");
    expect(input).not.toHaveClass("text-base");
    expect(input).not.toHaveClass("h-8");
    expect(input).toHaveClass("rounded-lg");
  });
});

describe("성적 표 크기", () => {
  it("성적 칸은 2.75rem 높이의 16px 이고 빈칸도 같은 높이다", () => {
    const { container } = render(
      <SubjectGradesField
        q4={1}
        middle={false}
        value={{}}
        onChange={() => undefined}
      />,
    );
    for (const input of screen.getAllByRole("textbox")) {
      expect(input).toHaveClass("h-11", "text-app-card-title");
      expect(input).toHaveClass("rounded-lg");
    }
    const fillers = container.querySelectorAll(
      ".fd-grade-filler > :last-child",
    );
    expect(fillers.length).toBeGreaterThan(0);
    for (const filler of fillers) expect(filler).toHaveClass("h-11");
    for (const label of container.querySelectorAll("label")) {
      expect(label).toHaveClass("text-ink-sub");
    }
  });

  it("모의고사 월 고르기는 안쪽 select 가 2.75rem 높이의 16px 이다", () => {
    render(
      <MockGradesField
        grade={3}
        diagnosedAt="2026-11-09"
        title="모의고사"
        value={{}}
        onChange={() => undefined}
      />,
    );
    const select = screen.getByRole("combobox", { name: "모의고사" });
    expect(select).toHaveClass("rounded-lg");
    expect(select.parentElement).toHaveClass(
      "[&_select]:h-11",
      "[&_select]:text-app-card-title",
    );
  });
});
