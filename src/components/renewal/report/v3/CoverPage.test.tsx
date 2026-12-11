import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import CoverPage from "@/components/renewal/report/v3/CoverPage";
import { FRONT_PAGES } from "@/components/renewal/report/v3/testPages";

const cover = FRONT_PAGES.cover;

describe("CoverPage 줄바꿈", () => {
  it("일곱 칸 단계 이름은 한국어 낱말 가운데서 끊기지 않는다", () => {
    render(<CoverPage cover={cover} />);
    expect(screen.getByText("우선순위")).toHaveClass("break-keep");
  });
});

describe("CoverPage", () => {
  it("shows student, grade and school type, date, headline, stages and basis", () => {
    render(<CoverPage cover={cover} />);
    expect(screen.getByText("김위닝")).toBeInTheDocument();
    expect(screen.getByText(/고등학교 2학년/)).toHaveTextContent("특목고");
    expect(screen.getByText("2026. 11. 10")).toBeInTheDocument();
    expect(screen.getByText(cover.headline)).toBeInTheDocument();
    expect(screen.getByText("우선순위")).toBeInTheDocument();
    expect(screen.getByText("41")).toBeInTheDocument();
    expect(screen.getByText(cover.basis)).toBeInTheDocument();
  });

  it("captions the 7 scores as PDF p1 and marks broken stages with a red dashed rule", () => {
    render(<CoverPage cover={cover} />);
    expect(
      screen.getByText(
        "7단계 학습관리 점수 \u00b7 붉은 표시는 순환이 끊기는 지점",
      ),
    ).toBeInTheDocument();
    const broken = screen.getByText("우선순위").closest("li");
    expect(broken).toHaveAttribute("data-broken", "true");
    expect(broken).toHaveClass("border-dashed", "border-error");
    expect(broken).toHaveTextContent("여기서 끊김");
    const kept = screen.getByText("목표 설정").closest("li");
    expect(kept).not.toHaveAttribute("data-broken");
  });

  it("lists every toc entry with its fixed two-digit page number", () => {
    render(<CoverPage cover={cover} />);
    const items = screen
      .getAllByRole("listitem")
      .filter((item) => item.closest("nav"));
    expect(items).toHaveLength(16);
    expect(items[6]).toHaveTextContent("07입시 준비도 \u00b7 목표 대학");
  });

  it("shows the PDF titles even when the engine toc carries its own section names", () => {
    const sheetTitles = {
      ...cover,
      toc: cover.toc.map((entry) => ({ ...entry, title: "섹션명" })),
    };
    render(<CoverPage cover={sheetTitles} />);
    const nav = screen.getByRole("navigation");
    expect(nav).not.toHaveTextContent("섹션명");
    expect(nav).toHaveTextContent("01진단 요약");
    expect(nav).toHaveTextContent("12 1주차 목표과제 플래너".replace(" ", ""));
  });

  it("M3 toc without page 7 keeps the other numbers and drops 07", () => {
    const m3 = { ...cover, toc: cover.toc.filter((entry) => entry.page !== 7) };
    render(<CoverPage cover={m3} />);
    const nav = screen.getByRole("navigation");
    expect(nav).not.toHaveTextContent("07");
    expect(nav).not.toHaveTextContent("목표 대학");
    expect(nav).toHaveTextContent("08재미로 보는 MBTI 학습 궁합");
  });

  it("omits the student name row when the profile has no name", () => {
    const { studentName: _name, ...noName } = cover;
    render(<CoverPage cover={noName} />);
    expect(screen.queryByText("학생명")).toBeNull();
  });
});

describe("CoverPage 좁은 화면", () => {
  // 서버 PDF 뷰포트(A4 794px)와 데스크톱은 sm(640px) 이상이라 기존 열 수를 그대로 쓴다.
  it("일곱 칸 단계 점수는 휴대폰에서 네 칸으로 접고 sm 이상에서 일곱 칸이다", () => {
    render(<CoverPage cover={cover} />);
    const stages = screen.getByText("우선순위").closest("ol");
    expect(stages).toHaveClass("grid-cols-4", "sm:grid-cols-7");
    expect(stages).not.toHaveClass("grid-cols-7");
  });

  it("목차는 휴대폰에서 한 열이고 sm 이상에서 두 열이다", () => {
    render(<CoverPage cover={cover} />);
    const toc = screen.getByRole("navigation").querySelector("ol");
    expect(toc).toHaveClass("grid-cols-1", "sm:grid-cols-2");
    expect(toc).not.toHaveClass("grid-cols-2");
  });

  it("학생 정보 줄은 휴대폰에서 한 열이고 sm 이상에서 1:2:1 세 열이다", () => {
    render(<CoverPage cover={cover} />);
    const info = screen.getByText("김위닝").closest("dl");
    expect(info).toHaveClass("grid-cols-1", "sm:grid-cols-[1fr_2fr_1fr]");
    expect(info).not.toHaveClass("grid-cols-[1fr_2fr_1fr]");
  });
});
