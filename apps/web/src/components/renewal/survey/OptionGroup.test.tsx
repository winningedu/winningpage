import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import OptionGroup from "@/components/renewal/survey/OptionGroup";

afterEach(cleanup);

describe("OptionGroup 크기", () => {
  it("보기는 16px 글자에 최소 2.75rem 높이이고, 긴 문구는 늘어날 수 있다", () => {
    render(<OptionGroup options={["보기 하나"]} value={null} />);
    const option = screen.getByRole("radio", { name: "보기 하나" });
    expect(option).toHaveClass("min-h-11", "gap-3", "px-4", "py-2");
    expect(option).toHaveClass("rounded-lg");
    expect(option.className).not.toMatch(/(^|\s)h-\d|min-h-17/);
    const text = screen.getByText("보기 하나");
    expect(text).toHaveClass("text-app-card-title");
    expect(text).not.toHaveClass("text-xl");
  });
});
