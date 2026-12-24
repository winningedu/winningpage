import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Page03Grades from "@/components/renewal/report/v3/Page03Grades";
import ReportV3View from "@/components/renewal/report/v3/ReportV3View";
import { gridColClasses } from "@/components/renewal/report/v3/testGrids";
import { FRONT_PAGES } from "@/components/renewal/report/v3/testPages";

const p3 = FRONT_PAGES.p3;

describe("Page03Grades 좁은 화면", () => {
  it("판정 배지와 설명 줄은 모자라면 줄을 바꿔 배지가 밖으로 나가지 않는다", () => {
    render(<Page03Grades page={p3} tocTitle="성적 진단" />);
    const cell = within(screen.getByRole("table"))
      .getByText("점검")
      .closest("td") as HTMLElement;
    expect(cell).toHaveClass("flex-wrap");
  });
});

describe("Page03Grades", () => {
  it("shows metrics, grade bars, the subject verdict table and exam ops", () => {
    render(<Page03Grades page={p3} tocTitle="성적 진단" />);
    expect(screen.getByText(p3.gpa)).toBeInTheDocument();
    expect(screen.getByText(p3.recent)).toBeInTheDocument();
    const school = screen.getByRole("list", { name: "내신 과목별 등급" });
    expect(school).toHaveTextContent("수학1.5");
    const mock = screen.getByRole("list", { name: "최근 모의고사 등급 9월" });
    expect(mock).toHaveTextContent("한국사2");
    const table = screen.getByRole("table");
    const row = within(table).getByText("수학").closest("tr") as HTMLElement;
    expect(within(row).getByText("점검")).toBeInTheDocument();
    expect(
      within(row).getByText("오답 원인을 확인합니다."),
    ).toBeInTheDocument();
    expect(screen.getByText("판정 규칙 안내문")).toBeInTheDocument();
    expect(screen.getByText(p3.examOps.heading)).toBeInTheDocument();
    expect(screen.getByText(p3.examOps.body)).toBeInTheDocument();
    expect(screen.getByText("3 / 16")).toBeInTheDocument();
  });

  it("shows the exam ops evidence line as PDF p4: 8-15 answer and the 10번 pick", () => {
    const { rerender } = render(
      <Page03Grades page={p3} tocTitle="성적 진단" />,
    );
    const line = screen.getByText(/^8-15 /);
    expect(line).toHaveTextContent(
      "8-15 별로 그렇지 않다 \u00b7 10번 시험장에서 답안 표시를 실수해 점수를 잃어요. 선택",
    );
    rerender(
      <Page03Grades
        page={{ ...p3, examOpsEvidence: { item: "8-15", answer: "보통이다" } }}
        tocTitle="성적 진단"
      />,
    );
    expect(screen.getByText(/^8-15 /)).toHaveTextContent(/^8-15 보통이다$/);
  });

  it("shows the exam ops verdict word beside the card title (spec row 76)", () => {
    render(<Page03Grades page={p3} tocTitle="성적 진단" />);
    const title = screen.getByText(p3.examOps.heading);
    expect(title.parentElement).toContainElement(
      screen.getByText(p3.examOpsVerdict as string),
    );
  });

  it("draws no mock grade card when the mock month has no grades", () => {
    const bars = {
      school: p3.bars?.school ?? [],
      mock: { month: 9, grades: [] },
    };
    render(<Page03Grades page={{ ...p3, bars }} tocTitle="성적 진단" />);
    expect(screen.queryByText("최근 모의고사 등급")).toBeNull();
  });

  it("lists 역사 in the grade bars and the verdict table (M3, six subjects)", () => {
    render(
      <Page03Grades
        page={{
          ...p3,
          bars: { school: [{ subject: "HISTORY", grade: 70 }] },
          subjects: {
            kind: "table",
            rows: [{ subject: "HISTORY", verdict: "KEEP", text: "유지 문구" }],
            note: "판정 규칙 안내문",
          },
        }}
        tocTitle="성적 진단"
      />,
    );
    expect(
      screen.getByRole("list", { name: "내신 과목별 등급" }),
    ).toHaveTextContent("역사70");
    expect(
      within(screen.getByRole("table")).getByText("역사"),
    ).toBeInTheDocument();
  });

  it("shows the excluded subjects note under the table when present", () => {
    if (p3.subjects.kind !== "table") throw new Error("fixture has a table");
    render(
      <Page03Grades
        page={{
          ...p3,
          subjects: { ...p3.subjects, excludedNote: "제외 과목 안내" },
        }}
        tocTitle="성적 진단"
      />,
    );
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("제외 과목 안내")).toBeInTheDocument();
  });

  it("skip note replaces the table and absent bars draw nothing", () => {
    const { bars: _bars, ...rest } = p3;
    render(
      <Page03Grades
        page={{ ...rest, subjects: { kind: "skip", note: "판정 생략 안내" } }}
        tocTitle="성적 진단"
      />,
    );
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("판정 생략 안내")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });
});

describe("Page03Grades 휴대폰 열 수", () => {
  it("지표 카드와 성적 카드는 휴대폰에서 한 열이고 sm 이상에서 기존 열 수를 쓴다", () => {
    const { container } = render(
      <Page03Grades page={p3} tocTitle="성적 진단" />,
    );
    expect(gridColClasses(container)).toEqual([
      ["grid-cols-1", "sm:grid-cols-3"],
      ["grid-cols-1", "sm:grid-cols-2"],
    ]);
  });
});

describe("리포트 3쪽 내신 과목별 제목", () => {
  it.each([
    ["중학교 1\u00b72학년", "내신 과목별 점수"],
    ["중학교 3학년", "내신 과목별 점수"],
    ["고등학교 2학년", "내신 과목별 등급"],
  ])("%s 은 %s 다", (gradeLabel, heading) => {
    render(
      <ReportV3View
        pages={{
          ...FRONT_PAGES,
          cover: { ...FRONT_PAGES.cover, gradeLabel },
        }}
        readOnly
      />,
    );
    expect(screen.getByRole("list", { name: heading })).toBeInTheDocument();
    expect(screen.getByText(heading)).toBeInTheDocument();
  });
});
