// 발급 결과 본문. 긴 아이디가 창 밖으로 넘치지 않는다.

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import IssuedPanel from "@/pages/console/teachers/IssuedPanel";

const LONG_ID = "SM26HB83".repeat(25);

describe("IssuedPanel", () => {
  it("끊을 곳 없는 긴 아이디는 break-all 로 줄바꿈한다", () => {
    render(
      <IssuedPanel
        rows={[
          {
            name: "박지훈",
            phoneLast4: "5678",
            grade: "",
            className: "",
            loginId: LONG_ID,
            tempPassword: "pw",
          },
        ]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(LONG_ID).className).toContain("break-all");
  });
});
