// 콘솔 알림 상자. 서버가 준 끊을 곳 없는 긴 문구가 상자 밖으로 넘치지 않도록 줄바꿈 클래스를 단다.

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Notice from "@/pages/console/Notice";

const LONG = "x".repeat(200);

describe("Notice", () => {
  it("끊을 곳 없는 긴 문구도 줄바꿈되도록 break-words 를 단다", () => {
    render(<Notice tone="Danger">{LONG}</Notice>);

    expect(screen.getByText(LONG).className).toContain("break-words");
  });
});
