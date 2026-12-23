// 목표관리 리포트 카드의 짧은 칩과 값이 낱말 가운데서 줄을 바꾸지 않는지 본다.

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ConditionTileCard from "@/components/goal/report/ConditionTileCard";
import GoalGaugeCard from "@/components/goal/report/GoalGaugeCard";
import LearningTypeCard from "@/components/goal/report/LearningTypeCard";
import SubjectDirectionCard from "@/components/goal/report/SubjectDirectionCard";

afterEach(cleanup);

describe("목표관리 리포트 줄바꿈", () => {
  it("컨디션 타일의 상태 이름과 평균 값은 줄을 바꾸지 않는다", () => {
    render(
      <ConditionTileCard
        title="컨디션"
        tiles={[{ label: "아주 좋음", value: "3회", avg: "평균 0.1h" }]}
      />,
    );
    expect(screen.getByText("아주 좋음")).toHaveClass("whitespace-nowrap");
    expect(screen.getByText("평균 0.1h")).toHaveClass("whitespace-nowrap");
  });

  it("학습 유형 배지는 줄을 바꾸지 않는다", () => {
    render(<LearningTypeCard title="학습 유형" badge="꾸준형" body="본문" />);
    expect(screen.getByText("꾸준형")).toHaveClass("whitespace-nowrap");
  });

  it("게이지 카드의 회차 칩은 줄을 바꾸지 않는다", () => {
    render(<GoalGaugeCard label="모의고사" round="3회차" value={78.4} />);
    expect(screen.getByText("3회차")).toHaveClass("whitespace-nowrap");
  });

  it("과목 방향 카드의 배지와 자료 칩은 줄을 바꾸지 않는다", () => {
    render(
      <SubjectDirectionCard
        name="수학"
        zoneLabel="안정권"
        badge="유지"
        materials={["기출 정리"]}
      />,
    );
    expect(screen.getByText("유지")).toHaveClass("whitespace-nowrap");
    expect(screen.getByText("기출 정리")).toHaveClass("whitespace-nowrap");
  });
});
