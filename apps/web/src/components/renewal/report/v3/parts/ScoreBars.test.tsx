import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ScoreBars from "@/components/renewal/report/v3/parts/ScoreBars";
import { FRONT_PAGES } from "@/components/renewal/report/v3/testPages";

describe("ScoreBars 좁은 화면", () => {
  it("배지 칸은 내용 폭을 지키고 이름 칸과 막대 칸이 줄어들어 배지가 밖으로 나가지 않는다", () => {
    render(<ScoreBars bars={FRONT_PAGES.p5.mind.bars} />);
    const row = screen.getByText("불안 회복").closest("li") as HTMLElement;
    expect(row).toHaveClass(
      "sm:grid-cols-[minmax(0,7rem)_minmax(0,1fr)_2.5rem_auto]",
    );
    expect(screen.getByText("보통")).toHaveClass("whitespace-nowrap");
  });

  it("휴대폰에서는 이름, 점수, 배지를 윗줄에 두고 막대를 아랫줄 전폭으로 내린다", () => {
    render(<ScoreBars bars={FRONT_PAGES.p5.mind.bars} />);
    const row = screen.getByText("불안 회복").closest("li") as HTMLElement;
    expect(row).toHaveClass("grid-cols-[minmax(0,1fr)_2.5rem_auto]");
    expect(row).not.toHaveClass(
      "grid-cols-[minmax(0,7rem)_minmax(0,1fr)_2.5rem_auto]",
    );
    expect(screen.getByRole("img", { name: "불안 회복 65" })).toHaveClass(
      "order-last",
      "col-span-3",
      "sm:order-none",
      "sm:col-span-1",
    );
  });
});

describe("ScoreBars", () => {
  it("shows label, score and state per bar with a labeled bar", () => {
    render(<ScoreBars bars={FRONT_PAGES.p5.mind.bars} />);
    expect(screen.getAllByRole("img")).toHaveLength(3);
    expect(
      screen.getByRole("img", { name: "불안 회복 65" }),
    ).toBeInTheDocument();
    const row = screen.getByText("불안 회복").closest("li") as HTMLElement;
    expect(within(row).getByText("65")).toBeInTheDocument();
    expect(within(row).getByText("보통")).toBeInTheDocument();
  });
});
