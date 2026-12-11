import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ConfirmModal from "@/components/checkout/ConfirmModal";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("ConfirmModal 긴 문구 줄바꿈", () => {
  it("제목과 본문이 break-words 다", () => {
    render(
      <ConfirmModal title={`제목${LONG}`} onClose={vi.fn()}>
        {`본문${LONG}`}
      </ConfirmModal>,
    );

    expect(screen.getByText(`제목${LONG}`)).toHaveClass("break-words");
    expect(screen.getByText(`본문${LONG}`)).toHaveClass("break-words");
  });
});
