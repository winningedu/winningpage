import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ScheduleInput from "@/components/renewal/survey/ScheduleInput";
import { SCHEDULE_FIELD_LABELS } from "@/data/diagnosisSurveyV3";

afterEach(cleanup);

function renderRows(rows: { kind: string; date: string; subject: string }[]) {
  return render(
    <ScheduleInput
      value={rows}
      maxEvents={3}
      diagnosedAt="2026-11-09"
      onChange={() => undefined}
    />,
  );
}

describe("ScheduleInput 행 오류", () => {
  it("종류나 날짜 한쪽만 고른 행은 그 행 아래에 둘 다 고르라고 알린다", () => {
    renderRows([
      { kind: "PERF", date: "2026-11-27", subject: "" },
      { kind: "EXAM", date: "", subject: "" },
    ]);
    // 13 E24: 일정 종류와 날짜를 골라 주세요.
    const messages = screen.getAllByText("일정 종류와 날짜를 골라 주세요.");
    expect(messages).toHaveLength(1);
    expect(screen.getByLabelText("날짜 2")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("날짜 1")).not.toHaveAttribute("aria-invalid");
  });

  it("지난 날짜나 42일 밖 날짜는 고를 수 있는 기간을 알린다", () => {
    // 16 r30 past date; 06 C55 Day 42 of 2026-11-09 is 2026-12-20
    renderRows([{ kind: "PERF", date: "2026-11-08", subject: "" }]);
    expect(
      screen.getByText("2026-11-09부터 2026-12-20 사이 날짜를 골라 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("날짜 1")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(
      screen.getByLabelText(`${SCHEDULE_FIELD_LABELS.kind} 1`),
    ).not.toHaveAttribute("aria-invalid");
  });

  it("날짜와 과목 입력은 데스크톱에서도 16px 아래로 작아지지 않는다(QA 2026-11-26 6-2)", () => {
    renderRows([{ kind: "PERF", date: "2026-12-20", subject: "" }]);
    for (const name of [
      `${SCHEDULE_FIELD_LABELS.date} 1`,
      `${SCHEDULE_FIELD_LABELS.subject} 1`,
    ]) {
      const input = screen.getByLabelText(name);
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
    }
  });

  it("일정 종류 고르기는 안쪽 select 가 2.75rem 높이의 16px 이다", () => {
    renderRows([{ kind: "PERF", date: "2026-12-20", subject: "" }]);
    const select = screen.getByLabelText(`${SCHEDULE_FIELD_LABELS.kind} 1`);
    expect(select.parentElement).toHaveClass(
      "[&_select]:h-11",
      "[&_select]:text-app-card-title",
    );
    expect(select.closest("label")).toHaveClass("text-ink-sub");
    expect(select).toHaveClass("rounded-lg");
  });

  it("일정 추가와 삭제 버튼은 2.75rem 높이의 16px 이다", () => {
    renderRows([{ kind: "PERF", date: "2026-12-20", subject: "" }]);
    for (const name of ["일정 추가", "삭제"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveClass("h-11", "text-app-card-title");
      expect(button).toHaveClass("rounded-lg");
      expect(button).not.toHaveClass("h-8");
      expect(button).not.toHaveClass("text-sm");
    }
  });

  it("올바른 행에는 오류 문구가 없다", () => {
    renderRows([{ kind: "PERF", date: "2026-12-20", subject: "" }]);
    expect(screen.queryByText(/골라 주세요/)).toBeNull();
  });
});
