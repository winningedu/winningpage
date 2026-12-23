// 멘토 신청 검색칸. 늦게 확정되는 주소와 실제 표로 확인한다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createMemoryRouter, Link, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import MentorApplicationsAdmin from "@/pages/admin/mentor/MentorApplicationsAdmin";
import { app1, BASE, PATH } from "@/pages/admin/mentor/testKit";
import { on, resetApi } from "@/pages/admin/shared/fakeApi";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

const CONFIG = {
  title: "신청 관리",
  searchPlaceholder: "이름 검색",
  columns: [{ key: "name", label: "이름" }],
};

beforeEach(() => {
  resetApi();
  on("GET", BASE, {
    items: Array.from({ length: 25 }, (_, i) => ({
      ...app1,
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      name: i === 3 ? "김태운" : `지원자${i}`,
    })),
  });
});

afterEach(cleanup);

// 관리자 경로처럼 이동마다 비동기 미들웨어를 기다린다. 없으면 늦게 확정되는 주소가 재현되지 않는다.
async function renderScreen(entries: string[]) {
  const router = createMemoryRouter(
    [
      {
        path: `${PATH}/*`,
        middleware: [
          () => new Promise<void>((resolve) => setTimeout(resolve, 5)),
        ],
        element: (
          <>
            <MentorApplicationsAdmin config={CONFIG} />
            <Link to={PATH}>메뉴</Link>
          </>
        ),
      },
    ],
    { initialEntries: entries },
  );
  render(
    <SectionEditAccessProvider value={true}>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </SectionEditAccessProvider>,
  );
  const input =
    await screen.findByLabelText<HTMLInputElement>("신청 내역 검색");
  return { router, input };
}

const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
const SEARCHED = `${PATH}?q=${encodeURIComponent("김태운")}`;

test("입력한 직후 검색칸에 글자가 남는다", async () => {
  const { input } = await renderScreen([PATH]);

  type(input, "ㄱ");

  expect(input.value).toBe("ㄱ");
});

test("메뉴를 다시 누르면 검색칸이 빈다", async () => {
  const { input } = await renderScreen([SEARCHED]);
  expect(input.value).toBe("김태운");

  fireEvent.click(screen.getByText("메뉴"));

  await waitFor(() => expect(input.value).toBe(""));
});

test("뒤로 가면 검색어가 검색칸에 돌아온다", async () => {
  const { router, input } = await renderScreen([SEARCHED, PATH]);
  expect(input.value).toBe("");

  await act(() => router.navigate(-1));

  await waitFor(() => expect(input.value).toBe("김태운"));
});

test("2쪽에서 검색해도 찾은 행이 보인다", async () => {
  const { input } = await renderScreen([`${PATH}?page=2`]);
  await screen.findByRole("cell", { name: "지원자10" });

  type(input, "김태운");

  expect(
    await screen.findByRole("cell", { name: "김태운" }),
  ).toBeInTheDocument();
});

test("초성으로 검색하면 맞는 행만 남는다", async () => {
  const { input } = await renderScreen([PATH]);
  await screen.findByRole("cell", { name: "지원자0" });

  type(input, "ㄱㅌㅇ");

  await waitFor(() =>
    expect(screen.queryByRole("cell", { name: "지원자0" })).toBeNull(),
  );
  expect(screen.getByRole("cell", { name: "김태운" })).toBeInTheDocument();
});
