// 종합현황표 표. 콘솔과 회원 화면이 함께 쓰므로 응답에 없는 칸은 그리지 않는다.

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import OverviewSheetView from "@/components/premium-overview/OverviewSheetView";

const student = { name: "김서연", loginId: "seoyeon", grade: "고2" };

describe("OverviewSheetView", () => {
  it("진행과 공부시간이 없는 응답에는 그 칸과 버튼이 없다", () => {
    render(<OverviewSheetView sheet={{ student, dday: 12 }} />);

    expect(screen.getByText("D-12")).toBeTruthy();
    expect(screen.queryByText("서비스 진행")).toBeNull();
    expect(screen.queryByText("최근 7일 공부시간")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("D-day 가 없으면 남은 기간을 보이지 않는다", () => {
    render(<OverviewSheetView sheet={{ student, dday: null }} />);

    expect(screen.queryByText("남은 기간")).toBeNull();
  });

  it("학년이 없으면 학년 없음을 보이고 아이디가 없으면 비운다", () => {
    render(
      <OverviewSheetView
        sheet={{
          student: { name: "김서연", loginId: null, grade: null },
          dday: null,
        }}
      />,
    );

    expect(screen.getByRole("heading").nextSibling?.textContent).toBe(
      "학년 없음",
    );
  });
});
