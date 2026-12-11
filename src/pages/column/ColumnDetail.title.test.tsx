// 칼럼 상세의 게시판 이름(상단 링크, 찾을 수 없음 화면의 홈 링크)은 사이트별 설정(columnTitle)을 따른다.
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ title: "교육칼럼" }));
const columnApi = vi.hoisted(() => ({ column: null as unknown }));

vi.mock("@/config/site", () => ({
  site: {
    get columnTitle() {
      return state.title;
    },
    features: { columnVideo: false },
  },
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
  render(
    <MemoryRouter initialEntries={["/info/column/7"]}>
      <Routes>
        <Route path="/info/column/:id" element={<ColumnDetail />} />
      </Routes>
    </MemoryRouter>,
    { wrapper: QueryTestProvider },
  );
}

describe("ColumnDetail 게시판 이름", () => {
  beforeEach(() => {
    columnApi.column = null;
  });

  it.each([["교육칼럼"], ["칼럼-교육청소식"]])(
    "%s: 상단 링크와 홈으로 링크에 쓴다",
    async (title) => {
      state.title = title;
      columnApi.column = { id: "7", title: "제목" };
      renderDetail();
      expect(await screen.findByRole("link", { name: title })).toHaveAttribute(
        "href",
        "/info/column",
      );
    },
  );

  it.each([["교육칼럼"], ["칼럼-교육청소식"]])(
    "%s: 글이 없으면 홈으로 링크에 쓴다",
    async (title) => {
      state.title = title;
      columnApi.column = null;
      renderDetail();
      expect(
        await screen.findByRole("link", { name: `${title} 홈으로` }),
      ).toBeInTheDocument();
    },
  );
});
