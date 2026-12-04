import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdmissionModalShell from "./AdmissionModalShell";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("AdmissionModalShell 긴 문구 줄바꿈", () => {
  it("대학명과 제목이 break-words 다", () => {
    render(
      <AdmissionModalShell
        onClose={vi.fn()}
        eyebrow={`대학${LONG}`}
        title={`제목${LONG}`}
      />,
    );

    expect(screen.getByText(`대학${LONG}`)).toHaveClass("break-words");
    expect(screen.getByText(`제목${LONG}`)).toHaveClass("break-words");
  });
});
