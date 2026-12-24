import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AddMockExamGradeModal from "@/components/goal/modals/AddMockExamGradeModal";
import AddNaesinGradeModal from "@/components/goal/modals/AddNaesinGradeModal";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("성적 추가 모달 서버 오류 줄바꿈", () => {
  it("내신 성적 저장 실패 문구가 break-words 다", async () => {
    render(
      <AddNaesinGradeModal
        open
        onClose={vi.fn()}
        onSubmit={async () => ({ ok: false, detail: LONG })}
        timeZone="Asia/Seoul"
        isMiddle={false}
        initialEntry={{
          term: "1학기",
          enteredAt: "2026-12-01",
          subjects: {
            korean: "1",
            math: "1",
            english: "1",
            social_history: "1",
            science: "1",
            second_language: "1",
          },
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "수정 저장하기" }));

    expect(await screen.findByText(LONG)).toHaveClass("break-words");
  });

  it("모의고사 성적 저장 실패 문구가 break-words 다", async () => {
    render(
      <AddMockExamGradeModal
        open
        onClose={vi.fn()}
        onSubmit={async () => ({ ok: false, detail: LONG })}
        initialEntry={{
          term: "3월",
          examDate: "2026-03-01",
          subjects: {
            korean: "1",
            math: "1",
            english: "1",
            tam1: "1",
            tam2: "1",
          },
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "수정 저장하기" }));

    expect(await screen.findByText(LONG)).toHaveClass("break-words");
  });
});
