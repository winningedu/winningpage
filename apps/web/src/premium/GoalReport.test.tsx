import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

vi.mock("@/pages/goal/GrowthReport", () => ({
  default: () => <p>학생의 성장 리포트</p>,
}));

import GoalReport from "@/premium/GoalReport";

it("학생의 성장 리포트 위에 MY서비스로 돌아가는 링크를 둔다", () => {
  render(
    <MemoryRouter>
      <GoalReport />
    </MemoryRouter>,
  );

  expect(screen.getByText("학생의 성장 리포트")).toBeVisible();
  expect(screen.getByRole("link", { name: "MY서비스로" })).toHaveAttribute(
    "href",
    "/premium/my",
  );
});
