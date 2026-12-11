import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HandoffModal from "@/components/growth/plan/HandoffModal";
import type { ProgramHandoff } from "@/lib/growth/api";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("HandoffModal 긴 문구 줄바꿈", () => {
  it("전달 값 dd 가 break-words 다", () => {
    const handoff = {
      program: "self",
      theme: LONG,
      condition: { axis: null, title: "활동", description: null },
    } as unknown as ProgramHandoff;
    render(
      <HandoffModal
        handoff={handoff}
        issuedAt={null}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByText(LONG)).toHaveClass("break-words");
  });
});
