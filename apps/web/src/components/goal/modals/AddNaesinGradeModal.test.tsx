import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import AddNaesinGradeModal from "@/components/goal/modals/AddNaesinGradeModal";

// 2026-11-22T15:30Z = 서울 11/23, 로스앤젤레스 11/22. UTC 날짜(11/22)를 그대로 쓰면
// 서울 학생의 기본 날짜가 하루 어긋난다.
describe("AddNaesinGradeModal 기본 날짜", () => {
  afterEach(() => vi.useRealTimers());

  test.each([
    ["Asia/Seoul", "2026-11-23"],
    ["America/Los_Angeles", "2026-11-22"],
  ])("%s 학생의 입력일 기본값은 %s다", (timeZone, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-22T15:30:00Z"));
    render(
      <AddNaesinGradeModal
        open
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        timeZone={timeZone}
        isMiddle={false}
      />,
    );
    expect(screen.getByDisplayValue(expected)).toBeInTheDocument();
  });
});

const RAW_LABELS = ["국어", "수학", "영어", "사회", "과학", "역사"];

function renderModal(
  isMiddle: boolean,
  initialEntry?: ComponentProps<typeof AddNaesinGradeModal>["initialEntry"],
) {
  const onSubmit = vi.fn().mockResolvedValue({ ok: true });
  render(
    <AddNaesinGradeModal
      open
      onClose={vi.fn()}
      onSubmit={onSubmit}
      timeZone="Asia/Seoul"
      isMiddle={isMiddle}
      {...(initialEntry ? { initialEntry } : {})}
    />,
  );
  return onSubmit;
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const oldRecord = {
  term: "중3 2학기",
  enteredAt: "2025-12-01",
  subjects: {
    korean: 80,
    math: 90.5,
    english: 70,
    social_history: 80,
    science: 80,
    history: 75,
  },
  unit: "raw" as const,
};

describe("AddNaesinGradeModal 중학생 원점수", () => {
  test("추가는 여섯 과목 원점수 칸이고 다 채워야 저장한다", () => {
    const onSubmit = renderModal(true);
    for (const label of RAW_LABELS) {
      const input = screen.getByLabelText(label);
      expect(input).toHaveAttribute("min", "0");
      expect(input).toHaveAttribute("max", "100");
      expect(input).toHaveAttribute("step", "0.1");
      expect(input).toHaveAttribute("placeholder", "85");
    }
    expect(screen.queryByLabelText("제2외국어")).toBeNull();
    expect(screen.queryByText("등급")).toBeNull();

    fireEvent.change(screen.getByLabelText(/학기/), {
      target: { value: "중3 1학기" },
    });
    for (const label of RAW_LABELS.slice(0, 5)) type(label, "80");
    const save = screen.getByRole("button", { name: "성적 저장하기" });
    expect(save).toBeDisabled();
    type("역사", "75");
    fireEvent.click(save);

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        subjects: {
          korean: "80",
          math: "80",
          english: "80",
          social_history: "80",
          science: "80",
          history: "75",
        },
      }),
    );
  });

  test("중학생이 아니면 추가는 등급 칸이다", () => {
    renderModal(false);
    expect(screen.getByLabelText("제2외국어")).toHaveAttribute(
      "placeholder",
      "3.2",
    );
    expect(screen.queryByLabelText("역사")).toBeNull();
  });

  test("고1 이 원점수 기록을 고치면 원점수 칸에 그 값이 있다", () => {
    renderModal(false, oldRecord);
    expect(screen.getByLabelText("역사")).toHaveValue(75);
    expect(screen.getByLabelText("수학")).toHaveValue(90.5);
    expect(screen.queryByLabelText("제2외국어")).toBeNull();
  });

  test("중학생이 단위 없는 기록을 고치면 등급 칸이다", () => {
    const { unit: _unit, ...legacy } = oldRecord;
    renderModal(true, { ...legacy, subjects: { korean: 2 } });
    expect(screen.getByLabelText("제2외국어")).toBeInTheDocument();
    expect(screen.queryByLabelText("역사")).toBeNull();
  });
});

describe("AddNaesinGradeModal 학기 예시", () => {
  test("원점수 입력이면 중학교 학년으로 예를 든다", () => {
    renderModal(true);
    expect(screen.getByLabelText(/학기/)).toHaveAttribute(
      "placeholder",
      "예) 중2 2학기 중간",
    );
  });

  test("등급 입력이면 고등학교 학년으로 예를 든다", () => {
    renderModal(false);
    expect(screen.getByLabelText(/학기/)).toHaveAttribute(
      "placeholder",
      "예) 고2 2학기 중간",
    );
  });
});
