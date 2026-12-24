// 지정 목록. 표시, 쪽 번호.

import "@testing-library/jest-dom/vitest";
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import {
  BASE,
  item,
  renderDesignations,
} from "@/pages/admin/premium-designations/testKit";
import { on, resetApi } from "@/pages/admin/shared/fakeApi";

beforeEach(() => resetApi());
afterEach(cleanup);

const rowOf = async (name: string) =>
  (await screen.findByRole("link", { name })).closest("tr") as HTMLElement;

test("목록은 소속 정리 필요(이유)와 반 배정 필요를 보여 준다", async () => {
  on("GET", `${BASE}?page=1`, {
    items: [
      {
        ...item,
        releasedAt: "2026-12-01T00:00:00Z",
        needsCleanup: true,
        restoreReason: "이전 학원이 닫혔습니다.",
      },
      { ...item, id: "d2", studentName: "박서준", classNeeded: true },
    ],
    total: 2,
  });
  renderDesignations();

  const first = await rowOf("김지원");
  expect(within(first).getByText("소속 정리 필요")).toBeInTheDocument();
  expect(
    within(first).getByText("이전 학원이 닫혔습니다."),
  ).toBeInTheDocument();
  expect(within(first).getByText(/^해제/)).toBeInTheDocument();
  const second = await rowOf("박서준");
  expect(within(second).getByText("반 배정 필요")).toBeInTheDocument();
  expect(
    within(second).getByText("2026-03-01 ~ 2027-02-28"),
  ).toBeInTheDocument();
});
