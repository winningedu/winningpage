import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ViewerStatusOverlay } from "@/pages/performance/PerformanceReportsPage";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("ViewerStatusOverlay 긴 오류 문구", () => {
  it("상자가 폭을 넘지 않고 높이를 넘으면 스크롤된다", () => {
    render(
      <ViewerStatusOverlay loading={false} error={LONG} onDismiss={vi.fn()} />,
    );

    const box = screen.getByText(LONG);
    expect(box).toHaveClass(
      "w-[calc(100%-2rem)]",
      "break-words",
      "max-h-[85dvh]",
      "overflow-y-auto",
    );
  });
});
