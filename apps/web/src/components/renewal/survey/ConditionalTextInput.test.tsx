import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ConditionalTextInput from "@/components/renewal/survey/ConditionalTextInput";

afterEach(cleanup);

describe("ConditionalTextInput 크기", () => {
  it("한 줄 입력은 2.75rem 높이의 16px 이다", () => {
    render(<ConditionalTextInput label="희망 대학" value="" />);
    const input = screen.getByLabelText("희망 대학");
    expect(input).toHaveClass("text-app-card-title", "text-ink-title");
    expect(input).not.toHaveClass("text-xl");
    expect(input.parentElement).toHaveClass("h-11", "rounded-lg");
  });
});
