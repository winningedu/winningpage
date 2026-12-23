import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Page02Goal from "@/components/renewal/report/v3/Page02Goal";
import { gridColClasses } from "@/components/renewal/report/v3/testGrids";
import { FRONT_PAGES } from "@/components/renewal/report/v3/testPages";

const p2 = FRONT_PAGES.p2;

describe("Page02Goal", () => {
  it("marks the chosen step of the 6-step specificity bar and shows the target", () => {
    const { container } = render(<Page02Goal page={p2} tocTitle="목표 진단" />);
    const steps = container.querySelectorAll("[data-step]");
    expect(steps).toHaveLength(6);
    expect(steps[0]).toHaveAttribute("aria-current", "step");
    expect(steps[1]).not.toHaveAttribute("aria-current");
    expect(screen.getByText(/고려대학교/)).toHaveTextContent("경제학과");
    expect(screen.getByText("2 / 16")).toBeInTheDocument();
  });

  it("shows reason chips with intrinsic and extrinsic counts, and hides them when q3r was hidden", () => {
    const { rerender } = render(<Page02Goal page={p2} tocTitle="목표 진단" />);
    expect(screen.getByText("희망 직업과 연결되어 있어서")).toBeInTheDocument();
    expect(screen.getByText("내재 동기").nextSibling).toHaveTextContent("2");
    const { reasons: _r, ...noReasons } = p2;
    rerender(<Page02Goal page={noReasons} tocTitle="목표 진단" />);
    expect(screen.queryByText("희망 직업과 연결되어 있어서")).toBeNull();
    expect(screen.queryByText("내재 동기")).toBeNull();
  });

  it("highlights the matrix cell, and none for NA", () => {
    const { container, rerender } = render(
      <Page02Goal page={p2} tocTitle="목표 진단" />,
    );
    const current = container.querySelectorAll(
      '[data-cell][aria-current="true"]',
    );
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("data-cell", "C_IN");
    expect(container.querySelectorAll("[data-cell]")).toHaveLength(6);
    const { highlighted: _h, ...matrix } = p2.matrix;
    rerender(<Page02Goal page={{ ...p2, matrix }} tocTitle="목표 진단" />);
    expect(
      container.querySelector('[data-cell][aria-current="true"]'),
    ).toBeNull();
  });

  it("shows the NA name and desc as the matrix note when the cell is NA", () => {
    const { highlighted: _h, ...rest } = p2.matrix;
    render(
      <Page02Goal
        page={{
          ...p2,
          matrix: { ...rest, note: { name: "NA name", desc: "NA desc" } },
        }}
        tocTitle="목표 진단"
      />,
    );
    expect(screen.getByText("NA name")).toBeInTheDocument();
    expect(screen.getByText("NA desc")).toBeInTheDocument();
  });

  it("fills ladder rungs from the payload and shows ladder text and tips", () => {
    const { container } = render(<Page02Goal page={p2} tocTitle="목표 진단" />);
    const rungs = container.querySelectorAll("[data-rung]");
    expect(rungs).toHaveLength(3);
    expect(rungs[0]).toHaveAttribute("data-filled", "true");
    expect(rungs[2]).toHaveAttribute("data-filled", "false");
    // spec row 60: an empty rung reads 「비어 있음」 on the page, not only to screen readers
    const empty = screen.getByText("비어 있음");
    expect(rungs[2]).toContainElement(empty);
    expect(empty).not.toHaveClass("sr-only");
    expect(screen.getByText(p2.ladder.text)).toBeInTheDocument();
    for (const tip of p2.tips)
      expect(screen.getByText(tip)).toBeInTheDocument();
  });

  it("writes each filled rung's content and question like PDF p3, never for an empty rung", () => {
    const { container } = render(<Page02Goal page={p2} tocTitle="목표 진단" />);
    const [far, mid, near] = Array.from(
      container.querySelectorAll("[data-rung]"),
    );
    const { rungs } = p2.ladder;
    if (!rungs) throw new Error("the fixture carries rung content");
    expect(far).toHaveTextContent(rungs.far.text);
    expect(far).toHaveTextContent(rungs.far.source);
    expect(mid).toHaveTextContent(rungs.mid.text);
    expect(mid).toHaveTextContent(rungs.mid.source);
    expect(mid).toHaveTextContent(rungs.mid.answer);
    expect(near).not.toHaveTextContent(rungs.near.text);
    expect(near).not.toHaveTextContent(rungs.near.answer);
  });
});

describe("Page02Goal 좁은 화면", () => {
  it("카드 묶음과 단계 막대는 휴대폰에서 접고 sm 이상에서 기존 열 수를 쓴다", () => {
    const { container } = render(<Page02Goal page={p2} tocTitle="목표 진단" />);
    expect(gridColClasses(container)).toEqual([
      ["grid-cols-1", "sm:grid-cols-2"],
      ["grid-cols-3", "sm:grid-cols-6"],
      ["grid-cols-[1fr_auto]"],
      ["grid-cols-[5rem_1fr_1fr_1fr]"],
      ["grid-cols-1", "sm:grid-cols-2"],
    ]);
  });

  it("2 x 3 행렬은 접을 수 없어 자기 상자 안에서만 가로로 밀린다", () => {
    const { container } = render(<Page02Goal page={p2} tocTitle="목표 진단" />);
    const grid = container.querySelector(
      '[class*="grid-cols-[5rem_1fr_1fr_1fr]"]',
    );
    expect(grid).toHaveClass("min-w-[28rem]", "sm:min-w-0");
    expect(grid?.parentElement).toHaveClass("overflow-x-auto");
  });
});
