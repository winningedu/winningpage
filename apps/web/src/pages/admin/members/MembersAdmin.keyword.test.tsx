// 회원 검색칸. 늦게 확정되는 주소와 실제 표로 확인한다.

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

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: true } },
}));

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

import MembersAdmin from "@/pages/admin/members/MembersAdmin";
import { routeApi } from "@/pages/admin/members/testHelpers";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

const MEMBERS = "/admin/members";
const CONFIG = {
  title: "회원",
  searchPlaceholder: "검색",
  columns: [{ key: "name", label: "이름" }],
};

const MEMBER_ROWS = Array.from({ length: 25 }, (_, i) => ({
  id: `p-${i}`,
  name: i === 3 ? "김태운" : `회원${i}`,
  member_type: "student",
}));
type ListRequest = { searchParams: Record<string, string> };

beforeEach(() => {
  routeApi(http.get, {
    // 서버처럼 검색어로 거르고 20행씩 나눈다.
    "admin/members": ({ searchParams }: ListRequest) => {
      const { q, page } = searchParams;
      const found = MEMBER_ROWS.filter(
        (row) => !q || row.name === (q === "ㄱㅌㅇ" ? "김태운" : q),
      );
      const from = (Number(page) - 1) * 20;
      return { items: found.slice(from, from + 20), total: found.length };
    },
  });
});

afterEach(cleanup);

// 관리자 경로처럼 이동마다 비동기 미들웨어를 기다린다. 없으면 늦게 확정되는 주소가 재현되지 않는다.
async function renderScreen(entries: string[]) {
  const router = createMemoryRouter(
    [
      {
        path: `${MEMBERS}/*`,
        middleware: [
          () => new Promise<void>((resolve) => setTimeout(resolve, 5)),
        ],
        element: (
          <>
            <MembersAdmin config={CONFIG} />
            <Link to={MEMBERS}>메뉴</Link>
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
  const input = await screen.findByLabelText<HTMLInputElement>("회원 검색");
  return { router, input };
}

const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
const SEARCHED = `${MEMBERS}?q=${encodeURIComponent("김태운")}`;

test("입력한 직후 검색칸에 글자가 남는다", async () => {
  const { input } = await renderScreen([MEMBERS]);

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
  const { router, input } = await renderScreen([SEARCHED, MEMBERS]);
  expect(input.value).toBe("");

  await act(() => router.navigate(-1));

  await waitFor(() => expect(input.value).toBe("김태운"));
});

test("2쪽에서 검색해도 찾은 행이 보인다", async () => {
  const { input } = await renderScreen([`${MEMBERS}?page=2`]);
  await screen.findByRole("cell", { name: "회원20" });

  type(input, "김태운");

  expect(
    await screen.findByRole("cell", { name: "김태운" }, { timeout: 4000 }),
  ).toBeInTheDocument();
});

test("초성으로 검색하면 맞는 행만 남는다", async () => {
  const { input } = await renderScreen([MEMBERS]);
  await screen.findByRole("cell", { name: "회원0" });

  type(input, "ㄱㅌㅇ");

  // 디바운스 300ms 뒤에 서버 응답이 온다.
  await waitFor(
    () => expect(screen.queryByRole("cell", { name: "회원0" })).toBeNull(),
    { timeout: 4000 },
  );
  expect(screen.getByRole("cell", { name: "김태운" })).toBeInTheDocument();
});
