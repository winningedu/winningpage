// 종합현황표 표. 콘솔과 회원 화면이 함께 쓰므로 응답에 없는 칸은 그리지 않는다.

import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import OverviewSheetView from "@/components/premium-overview/OverviewSheetView";

const student = { name: "김서연", loginId: "seoyeon", grade: "고2" };

describe("OverviewSheetView", () => {
  it("진행과 공부시간이 없는 응답에는 그 칸과 버튼이 없다", () => {
    render(<OverviewSheetView sheet={{ student, dday: 12 }} />);

    expect(screen.getByText("D-12")).toBeTruthy();
    expect(screen.queryByText("서비스 진행")).toBeNull();
    expect(screen.queryByText("최근 7일 공부시간")).toBeNull();
    expect(screen.queryByText("리포트와 옵션 서비스")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("정기 리포트의 자료 수와 옵션 신청 여부를 항목 이름과 함께 보인다", () => {
    const round = (materialCount: number, status: "등록" | "해제" | null) => ({
      round: 1,
      roundId: status && "r1",
      status,
      materialCount,
      lastUploadedAt: null,
    });
    render(
      <OverviewSheetView
        sheet={{
          student,
          dday: null,
          materials: {
            schoolYear: 2026,
            items: [
              {
                item: "내신결과 상담",
                rounds: [round(2, "등록"), round(1, "등록")],
              },
              { item: "연간 성장결과", rounds: [round(0, null)] },
              { item: "수시면접", rounds: [round(1, "등록")] },
              { item: "자기소개서", rounds: [round(3, "해제")] },
            ],
          },
        }}
      />,
    );
    const rowOf = (name: string) =>
      within(screen.getByText(name).closest("li") as HTMLElement);

    expect(rowOf("내신결과 상담").getByText("자료 3개")).toBeTruthy();
    expect(rowOf("연간 성장결과").getByText("자료 0개")).toBeTruthy();
    expect(rowOf("수시면접").getByText("신청, 자료 1개")).toBeTruthy();
    expect(
      rowOf("자기소개서(과기원, 사관학교)").getByText("신청 없음"),
    ).toBeTruthy();
  });

  it("자료함 주소를 받으면 요약 묶음에 자료함 링크를 두고, 없으면 두지 않는다", () => {
    const sheet = {
      student,
      dday: null,
      materials: { schoolYear: 2026, items: [] },
    };
    const view = render(
      <MemoryRouter>
        <OverviewSheetView sheet={sheet} materialsHref="/materials?s=1" />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("link", { name: "자료함" }).getAttribute("href"),
    ).toBe("/materials?s=1");

    view.rerender(<OverviewSheetView sheet={sheet} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("D-day 가 없으면 남은 기간을 보이지 않는다", () => {
    render(<OverviewSheetView sheet={{ student, dday: null }} />);

    expect(screen.queryByText("남은 기간")).toBeNull();
  });
});
