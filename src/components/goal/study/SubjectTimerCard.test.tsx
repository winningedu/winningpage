import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import SubjectTimerCard from "@/components/goal/study/SubjectTimerCard";

afterEach(cleanup);

function renderCard(targetHours: number) {
  render(
    <SubjectTimerCard
      label="국어"
      colorKey="korean"
      targetHours={targetHours}
      elapsedSeconds={0}
      running={false}
    />,
  );
}

test.each([
  [1.0833333333333333, "목표 1.1h"],
  [2, "목표 2h"],
  [1.5, "목표 1.5h"],
  [1.04, "목표 1h"],
  [0, "목표 0h"],
])("목표 %s 시간은 %s 로 보인다", (hours, text) => {
  renderCard(hours);
  expect(screen.getByRole("button", { name: new RegExp(text) })).toBeVisible();
});

test("편집 입력의 처음 값도 소수 첫째 자리까지만 보인다", () => {
  renderCard(1.0833333333333333);
  fireEvent.click(screen.getByRole("button", { name: /목표/ }));
  expect(screen.getByLabelText("국어 목표 시간(시간)")).toHaveValue(1.1);
});
