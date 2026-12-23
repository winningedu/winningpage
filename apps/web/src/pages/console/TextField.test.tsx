// 콘솔 입력 칸. 서버가 준 긴 오류 문구가 칸 밖으로 넘치지 않는다.

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import TextField from "@/pages/console/TextField";

const LONG = "e".repeat(200);

describe("TextField", () => {
  it("끊을 곳 없는 긴 오류 문구도 줄바꿈되도록 break-words 를 단다", () => {
    render(<TextField label="이름" error={LONG} />);

    expect(screen.getByText(LONG).className).toContain("break-words");
  });
});
