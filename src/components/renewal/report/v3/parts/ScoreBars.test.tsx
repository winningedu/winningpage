import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FRONT_PAGES } from "../testPages";
import ScoreBars from "./ScoreBars";

describe("ScoreBars 좁은 화면", () => {
  it("배지 칸은 내용 폭을 지키고 이름 칸과 막대 칸이 줄어들어 배지가 밖으로 나가지 않는다", () => {
    render(<ScoreBars bars={FRONT_PAGES.p5.mind.bars} />);
    const row = screen.getByText("불안 회복").closest("li") as HTMLElement;
    expect(row.className).toContain(
      "grid-cols-[minmax(0,7rem)_minmax(0,1fr)_2.5rem_auto]",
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
