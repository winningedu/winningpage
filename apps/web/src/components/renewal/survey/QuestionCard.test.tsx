import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import QuestionCard from "@/components/renewal/survey/QuestionCard";

afterEach(cleanup);

function renderCard() {
  return render(
    <QuestionCard
      number={3}
      category="기본정보"
      title="질문"
      helper="하나만 선택해 주세요."
      maxSelect={3}
      selectedCount={1}
    />,
  );
}

describe("QuestionCard 크기와 색", () => {
  it("문항 글자는 앱 화면의 구역 제목 크기다", () => {
    renderCard();
    const title = screen.getByRole("heading", { level: 3 });
    expect(title).toHaveClass("text-app-section", "font-medium");
    expect(title.className).not.toMatch(/text-(xl|2xl)/);
  });

  it("분류와 안내 글자는 13px 진한 회색이다", () => {
    renderCard();
    for (const text of ["기본정보", "하나만 선택해 주세요."]) {
      expect(screen.getByText(text)).toHaveClass(
        "text-app-label",
        "text-ink-sub",
      );
    }
    expect(screen.getByText("1 / 3")).toHaveClass(
      "text-app-label",
      "text-ink-sub",
    );
  });

  it("번호 배지는 2rem 정사각형에 16px 진한 글자다", () => {
    renderCard();
    expect(screen.getByText("3")).toHaveClass(
      "size-8",
      "text-app-card-title",
      "text-ink",
    );
  });
});

describe("QuestionCard 여백", () => {
  it("카드 상하 여백은 2rem 이고 좌우 여백은 그대로다", () => {
    const { container } = renderCard();
    expect(container.firstChild).toHaveClass(
      "py-8",
      "px-6",
      "sm:px-10",
      "wide:px-perf-inset",
    );
    expect(container.firstChild).not.toHaveClass("sm:py-10");
  });
});
