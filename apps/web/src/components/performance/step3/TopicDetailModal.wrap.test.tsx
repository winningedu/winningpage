import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TopicDetailModal from "@/components/performance/step3/TopicDetailModal";

describe("TopicDetailModal 푸터 버튼", () => {
  it("좁은 폭에서 줄어들 수 있다", () => {
    render(
      <TopicDetailModal
        open
        topic={{
          id: "t",
          title: "주제",
          detail: [{ label: "개요", text: "내용" }],
        }}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    for (const name of ["다른 주제 보기", "이 주제로 확정하기"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveClass("min-w-0");
      expect(button).not.toHaveClass("shrink-0");
    }
  });
});
