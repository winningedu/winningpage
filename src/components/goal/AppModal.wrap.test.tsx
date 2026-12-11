import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AppModal from "@/components/goal/AppModal";

describe("AppModal 긴 문구 줄바꿈", () => {
  it("children 래퍼가 min-w-0 이다", () => {
    render(
      <AppModal open onClose={vi.fn()} title="t">
        <p>본문</p>
      </AppModal>,
    );

    expect(screen.getByText("본문").parentElement).toHaveClass("min-w-0");
  });
});
