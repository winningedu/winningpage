// 교육칼럼 상세의 조회수(BRD-002). 읽어 온 글마다 한 번 올린다.

import { act, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const columnApi = vi.hoisted(() => ({
  column: null as unknown,
  post: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) =>
  (await import("@/lib/board/boardApi.testkit")).boardApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    {
      columns: [],
      categories: [],
      get column() {
        return columnApi.column;
      },
      post: columnApi.post,
    },
  ),
);
vi.mock("@/components/column/ColumnBody", () => ({
  default: () => <div />,
  hasBlockContent: () => false,
}));

import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import ColumnDetail from "@/pages/column/ColumnDetail";

function renderDetail() {
  const router = createMemoryRouter(
    [{ path: "/info/column/:id", element: <ColumnDetail /> }],
    { initialEntries: ["/info/column/a"] },
  );
  render(
    <StrictMode>
      <QueryTestProvider>
        <RouterProvider router={router} />
      </QueryTestProvider>
    </StrictMode>,
  );
  return router;
}

// 뒤늦게 나가는 요청까지 기다린다.
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 20)));

beforeEach(() => {
  columnApi.column = null;
  columnApi.post.mockClear();
});

describe("ColumnDetail 조회수", () => {
  it("연 글마다 한 번 올리고, 다른 글로 옮기면 그 글도 올린다", async () => {
    columnApi.column = { id: "a", title: "첫 글" };
    const router = renderDetail();
    await screen.findByRole("heading", { name: "첫 글" });
    await settle();
    expect(columnApi.post.mock.calls).toEqual([
      ["board/view", { source: "galleries", id: "a" }],
    ]);

    columnApi.column = { id: "b", title: "둘째 글" };
    await act(() => router.navigate("/info/column/b"));
    await screen.findByRole("heading", { name: "둘째 글" });
    await settle();
    expect(columnApi.post.mock.calls).toEqual([
      ["board/view", { source: "galleries", id: "a" }],
      ["board/view", { source: "galleries", id: "b" }],
    ]);
  });

  it("없는 글은 올리지 않는다", async () => {
    renderDetail();
    await screen.findByRole("heading", { name: "게시글을 찾을 수 없습니다." });
    await settle();
    expect(columnApi.post).not.toHaveBeenCalled();
  });
});
