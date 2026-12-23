import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MyPageModalShell from "@/components/mypage/MyPageModalShell";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("MyPageModalShell 긴 문구 줄바꿈", () => {
  it("제목과 부제가 break-words 다", () => {
    render(
      <MyPageModalShell open title={`제목${LONG}`} subtitle={`부제${LONG}`} />,
    );

    expect(screen.getByRole("heading")).toHaveClass("break-words");
    expect(screen.getByText(`부제${LONG}`)).toHaveClass("break-words");
  });
});
