import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ProfileField from "@/components/mypage/ProfileField";

describe("ProfileField stackBelowSm", () => {
  it("sm 이상에서 입력과 버튼을 위쪽 기준으로 맞춘다", () => {
    const { container } = render(
      <ProfileField label="학교" actionLabel="변경" value="" stackBelowSm />,
    );
    const row = container.querySelector("input")?.parentElement;

    expect(row).toHaveClass("flex-col", "sm:flex-row", "sm:items-start");
    expect(row).not.toHaveClass("sm:items-center");
  });
});
