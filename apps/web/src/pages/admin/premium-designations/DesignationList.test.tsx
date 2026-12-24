// 지정 목록. 표시, 쪽 번호.

import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import {
  BASE,
  item,
  PATH,
  renderDesignations,
} from "@/pages/admin/premium-designations/testKit";
import { callsTo, on, resetApi } from "@/pages/admin/shared/fakeApi";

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

test("쪽 번호는 주소에 두고, 범위를 넘으면 1쪽으로 간다", async () => {
  on("GET", `${BASE}?page=1`, { items: [item], total: 21 });
  on("GET", `${BASE}?page=2`, { items: [item], total: 21 });
  on("GET", `${BASE}?page=9`, { items: [], total: 21 });
  const { router } = renderDesignations(`${PATH}?page=9`);

  await waitFor(() => expect(router.state.location.search).toBe(""));
  fireEvent.click(await screen.findByRole("button", { name: "2페이지" }));
  await waitFor(() => expect(callsTo("GET", `${BASE}?page=2`)).toHaveLength(1));
  expect(router.state.location.search).toBe("?page=2");
});

test("처음 열 때만 스켈레톤을 보이고 다음 쪽이 올 때까지 앞 쪽을 흐리게 둔다", async () => {
  on("GET", `${BASE}?page=1`, { items: [item], total: 21 });
  on("GET", `${BASE}?page=2`, () => new Promise(() => {}));
  renderDesignations();
  expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");

  const row = await rowOf("김지원");
  expect(row.closest(".opacity-60")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "2페이지" }));

  await waitFor(() => expect(row.closest(".opacity-60")).not.toBeNull());
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("지정이 하나도 없으면 알린다", async () => {
  on("GET", `${BASE}?page=1`, { items: [], total: 0 });
  renderDesignations();

  expect(
    await screen.findByText("지정한 회원이 없습니다."),
  ).toBeInTheDocument();
});
