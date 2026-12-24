import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import AddMockExamGradeModal from "@/components/goal/modals/AddMockExamGradeModal";
import AddNaesinGradeModal from "@/components/goal/modals/AddNaesinGradeModal";
import AddScheduleFullModal from "@/components/goal/modals/AddScheduleFullModal";
import AddWorkbookModal from "@/components/goal/modals/AddWorkbookModal";

// 모달은 닫힌 동안에도 마운트된 채라, open이 true로 바뀔 때마다 폼을 initial 기준으로
// 다시 채운다는 현재 동작을 고정한다(특성화 테스트).
describe("성적, 일정, 문제집 모달은 다시 열릴 때 폼을 initial 기준으로 채운다", () => {
  test("내신 모달: 수정 후 닫았다 다시 열면 입력값이 initialEntry로 돌아온다", () => {
    const entry = {
      term: "1학년 1학기",
      enteredAt: "2026-03-02",
      subjects: { korean: "2", math: "3" },
    };
    const props = {
      onClose: vi.fn(),
      onSubmit: vi.fn(),
      timeZone: "Asia/Seoul",
    };
    const { rerender } = render(
      <AddNaesinGradeModal
        isMiddle={false}
        {...props}
        open
        initialEntry={entry}
      />,
    );
    expect(screen.getByDisplayValue("1학년 1학기")).toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue("1학년 1학기"), {
      target: { value: "바뀐 학기" },
    });
    rerender(
      <AddNaesinGradeModal
        isMiddle={false}
        {...props}
        open={false}
        initialEntry={entry}
      />,
    );
    rerender(
      <AddNaesinGradeModal
        isMiddle={false}
        {...props}
        open
        initialEntry={entry}
      />,
    );
    expect(screen.getByDisplayValue("1학년 1학기")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("바뀐 학기")).not.toBeInTheDocument();
  });

  test("내신 모달: 열린 채로 initialEntry가 바뀌면 새 값으로 채운다", () => {
    const props = {
      onClose: vi.fn(),
      onSubmit: vi.fn(),
      timeZone: "Asia/Seoul",
    };
    const a = { term: "A학기", enteredAt: "2026-03-02", subjects: {} };
    const b = { term: "B학기", enteredAt: "2026-04-02", subjects: {} };
    const { rerender } = render(
      <AddNaesinGradeModal isMiddle={false} {...props} open initialEntry={a} />,
    );
    expect(screen.getByDisplayValue("A학기")).toBeInTheDocument();
    rerender(
      <AddNaesinGradeModal isMiddle={false} {...props} open initialEntry={b} />,
    );
    expect(screen.getByDisplayValue("B학기")).toBeInTheDocument();
    expect(screen.getByDisplayValue("2026-04-02")).toBeInTheDocument();
  });

  test("모의고사 모달: 수정 후 닫았다 다시 열면 응시일이 initialEntry로 돌아온다", () => {
    const entry = {
      term: "3월",
      examDate: "2026-03-26",
      subjects: { korean: "90" },
    };
    const props = { onClose: vi.fn(), onSubmit: vi.fn() };
    const { rerender } = render(
      <AddMockExamGradeModal {...props} open initialEntry={entry} />,
    );
    fireEvent.change(screen.getByDisplayValue("2026-03-26"), {
      target: { value: "2026-04-01" },
    });
    rerender(
      <AddMockExamGradeModal {...props} open={false} initialEntry={entry} />,
    );
    rerender(<AddMockExamGradeModal {...props} open initialEntry={entry} />);
    expect(screen.getByDisplayValue("2026-03-26")).toBeInTheDocument();
    expect(screen.getByDisplayValue("90")).toBeInTheDocument();
  });

  test("모의고사 모달: initialEntry 없이 다시 열면 응시일이 비어 있다", () => {
    const props = { onClose: vi.fn(), onSubmit: vi.fn() };
    const { rerender } = render(<AddMockExamGradeModal {...props} open />);
    const dateInput = screen.getByLabelText("응시일", { exact: false });
    fireEvent.change(dateInput, { target: { value: "2026-04-01" } });
    rerender(<AddMockExamGradeModal {...props} open={false} />);
    rerender(<AddMockExamGradeModal {...props} open />);
    expect(screen.queryByDisplayValue("2026-04-01")).not.toBeInTheDocument();
  });

  test("일정 모달: 처음 null이던 initial이 값으로 바뀌어 열리면 그 값으로 채운다", () => {
    const props = { onClose: vi.fn() };
    const { rerender } = render(
      <AddScheduleFullModal {...props} open={false} initial={null} />,
    );
    rerender(
      <AddScheduleFullModal
        {...props}
        open
        initial={{ id: 1, title: "중간고사", dueDate: "2026-05-01" }}
      />,
    );
    expect(screen.getByDisplayValue("중간고사")).toBeInTheDocument();
    expect(screen.getByDisplayValue("2026-05-01")).toBeInTheDocument();
  });

  test("일정 모달: 수정 후 닫았다 다시 열면 이름이 initial로 돌아온다", () => {
    const initial = { id: 1, title: "중간고사", dueDate: "2026-05-01" };
    const props = { onClose: vi.fn() };
    const { rerender } = render(
      <AddScheduleFullModal {...props} open initial={initial} />,
    );
    fireEvent.change(screen.getByDisplayValue("중간고사"), {
      target: { value: "기말고사" },
    });
    rerender(
      <AddScheduleFullModal {...props} open={false} initial={initial} />,
    );
    rerender(<AddScheduleFullModal {...props} open initial={initial} />);
    expect(screen.getByDisplayValue("중간고사")).toBeInTheDocument();
  });

  test("문제집 모달: 입력 후 닫았다 다시 열면 이름이 비고 프리셀렉트 과목이 남는다", () => {
    const props = { onClose: vi.fn(), onSubmit: vi.fn() };
    const { rerender } = render(
      <AddWorkbookModal {...props} open initialSubject="국어" />,
    );
    fireEvent.change(screen.getByLabelText("문제집 이름", { exact: false }), {
      target: { value: "수능특강" },
    });
    rerender(
      <AddWorkbookModal {...props} open={false} initialSubject="국어" />,
    );
    rerender(<AddWorkbookModal {...props} open initialSubject="국어" />);
    expect(screen.queryByDisplayValue("수능특강")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "국어" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});
