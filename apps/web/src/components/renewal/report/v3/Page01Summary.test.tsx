import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Page01Summary from "@/components/renewal/report/v3/Page01Summary";
import { gridColClasses } from "@/components/renewal/report/v3/testGrids";
import { FRONT_PAGES } from "@/components/renewal/report/v3/testPages";

const p1 = FRONT_PAGES.p1;

describe("Page01Summary", () => {
  it("shows title, lead, profile, radar, three KPIs, traits and the one thing", () => {
    const { container } = render(
      <Page01Summary page={p1} tocTitle="진단 요약" />,
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      p1.title,
    );
    expect(screen.getByText(p1.lead)).toBeInTheDocument();
    const { period: _period, ...textRows } = p1.profile;
    for (const value of Object.values(textRows)) {
      expect(screen.getAllByText(value).length).toBeGreaterThan(0);
    }
    expect(container.querySelectorAll("[data-axis]")).toHaveLength(7);
    expect(container.querySelector("[data-target-ring]")).not.toBeNull();
    expect(screen.getByText(p1.kpi1.label)).toBeInTheDocument();
    expect(screen.getByText(p1.kpi1.subtitle)).toBeInTheDocument();
    expect(screen.getByText("68.4")).toBeInTheDocument();
    expect(screen.getByText(p1.kpi3.sub)).toBeInTheDocument();
    expect(
      screen.getByText(p1.typeSummary?.body as string),
    ).toBeInTheDocument();
    for (const trait of p1.traits) {
      expect(screen.getByText(trait.heading)).toBeInTheDocument();
    }
    expect(screen.getByText(p1.one.title)).toBeInTheDocument();
    expect(screen.getByText(p1.one.actions[1] as string)).toBeInTheDocument();
    expect(screen.getByText("1 / 16")).toBeInTheDocument();
  });

  it("joins the period fields in the layout, PDF p1 style (22 r16)", () => {
    render(<Page01Summary page={p1} tocTitle="진단 요약" />);
    expect(screen.getByText("11/10(화) ~ 12/7(월) (4주)")).toBeInTheDocument();
    expect(screen.getByText("재진단 12/8(화)")).toBeInTheDocument();
  });

  it("SIMPLE response hides the student type block", () => {
    const { typeSummary: _type, ...simple } = p1;
    render(<Page01Summary page={simple} tocTitle="진단 요약" />);
    expect(
      screen.queryByText("목표 실행 불균형형", { exact: false }),
    ).toBeNull();
    expect(screen.queryByText(p1.typeSummary?.body as string)).toBeNull();
  });
});

describe("Page01Summary 좁은 화면", () => {
  it("카드 묶음은 휴대폰에서 한 열이고 sm 이상에서 기존 열 수를 쓴다", () => {
    const { container } = render(
      <Page01Summary page={p1} tocTitle="진단 요약" />,
    );
    expect(gridColClasses(container)).toEqual([
      ["grid-cols-1", "sm:grid-cols-2"],
      ["grid-cols-[6rem_1fr]"],
      ["grid-cols-1", "sm:grid-cols-3"],
      ["grid-cols-1", "sm:grid-cols-3"],
    ]);
  });
});

describe("Page01Summary 이번 달 딱 하나 상자", () => {
  it("휴대폰에서는 제목 아래에 행동을 쌓고 sm 이상에서 기존 가로 배치를 쓴다", () => {
    render(<Page01Summary page={p1} tocTitle="진단 요약" />);
    const box = screen.getByText(p1.one.title).closest("section");
    expect(box).toHaveClass("flex-col", "gap-2", "sm:flex-row", "sm:gap-6");
    expect(box).not.toHaveClass("flex-row", "gap-6");
    expect(screen.getByText(p1.one.title).closest("h3")).toHaveClass(
      "sm:w-24",
      "sm:shrink-0",
    );
  });
});
