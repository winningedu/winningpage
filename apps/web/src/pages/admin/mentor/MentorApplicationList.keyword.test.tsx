// 멘토 신청 검색칸. 늦게 확정되는 주소와 실제 표로 확인한다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  configure,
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
import { callsTo, on, resetApi } from "@/pages/admin/shared/fakeApi";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

// 전체 실행처럼 바쁠 때는 입력 대기 300ms 뒤 응답이 기본 1초를 넘긴다.
configure({ asyncUtilTimeout: 4000 });

const CONFIG = {
  title: "신청 관리",
  searchPlaceholder: "이름 검색",
  columns: [{ key: "name", label: "이름" }],
};

beforeEach(() => {
  resetApi();
  on("GET", BASE, (options: object) => found(options));
});

const ALL = Array.from({ length: 25 }, (_, i) => ({
  ...app1,
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  name: i === 3 ? "김태운" : `지원자${i}`,
}));
const sent = (options: object) =>
  (options as { searchParams: { q?: string; page: number } }).searchParams;
const sentQ = (options: object) => sent(options).q;
// 검색과 쪽 나눔은 서버가 한다. 가짜 서버는 검색어가 오면 김태운 한 건을 준다.
const found = (options: object, rows = ALL) => {
  const hit = sentQ(options) ? [ALL[3]] : rows;
  const from = (sent(options).page - 1) * 20;
  return { items: hit.slice(from, from + 20), total: hit.length };
};
const requested = () => callsTo("GET", BASE).map((c) => sentQ(c.options));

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
  await screen.findByRole("cell", { name: "지원자20" });

  type(input, "김태운");

  expect(
    await screen.findByRole("cell", { name: "김태운" }),
  ).toBeInTheDocument();
  // 옛 검색어의 1쪽을 따로 받지 않는다.
  expect(callsTo("GET", BASE).map((c) => sent(c.options))).toEqual([
    { page: 2 },
    { q: "김태운", page: 1 },
  ]);
});

test("없는 쪽이면 1쪽으로 옮긴다", async () => {
  const { router } = await renderScreen([`${PATH}?page=9`]);

  await screen.findByRole("cell", { name: "지원자0" });

  expect(router.state.location.search).toBe("");
});

test("다음 쪽을 받는 동안 이전 쪽을 흐리게 두고 한 쪽을 건너뛰지 않는다", async () => {
  const rows = [...ALL, ...ALL.map((r) => ({ ...r, id: `b-${r.id}` }))];
  on("GET", BASE, (options: object) =>
    sent(options).page === 1 ? found(options, rows) : new Promise(() => {}),
  );
  const { router } = await renderScreen([PATH]);
  const next = await screen.findByRole("button", { name: "다음 페이지" });

  fireEvent.click(next);
  await waitFor(() => expect(callsTo("GET", BASE)).toHaveLength(2));
  fireEvent.click(next);
  await new Promise((resolve) => setTimeout(resolve, 30));

  expect(router.state.location.search).toBe("?page=2");
  expect(
    screen.getByRole("table").closest("[aria-busy='true']"),
  ).not.toBeNull();
});

test("검색어는 입력이 멈춘 뒤 한 번만 서버로 보낸다", async () => {
  const { input } = await renderScreen([PATH]);
  await screen.findByRole("cell", { name: "지원자0" });

  type(input, "ㄱ");
  type(input, "ㄱㅌ");
  type(input, "ㄱㅌㅇ");

  await waitFor(() => expect(requested()).toEqual([undefined, "ㄱㅌㅇ"]));
});

test("늦게 온 옛 검색어의 응답은 화면에 남지 않는다", async () => {
  let releaseOld: (value: unknown) => void = () => {};
  on("GET", BASE, (options: object) => {
    if (sentQ(options) !== "옛") return found(options);
    return new Promise((resolve) => {
      releaseOld = resolve;
    });
  });
  const { input } = await renderScreen([PATH]);
  await screen.findByRole("cell", { name: "지원자0" });
  type(input, "옛");
  await waitFor(() => expect(requested()).toContain("옛"));

  type(input, "김태운");
  await waitFor(() =>
    expect(screen.queryByRole("cell", { name: "지원자0" })).toBeNull(),
  );
  await act(async () => releaseOld({ items: [ALL[0]] }));

  expect(screen.getByRole("cell", { name: "김태운" })).toBeInTheDocument();
  expect(screen.queryByRole("cell", { name: "지원자0" })).toBeNull();
});

test("초성으로 검색하면 서버가 찾은 행만 남는다", async () => {
  const { input } = await renderScreen([PATH]);
  await screen.findByRole("cell", { name: "지원자0" });

  type(input, "ㄱㅌㅇ");

  await waitFor(() =>
    expect(screen.queryByRole("cell", { name: "지원자0" })).toBeNull(),
  );
  expect(screen.getByRole("cell", { name: "김태운" })).toBeInTheDocument();
});
