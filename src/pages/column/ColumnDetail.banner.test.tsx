// 칼럼 상세의 첫 이미지는 제목 영역 폭의 배너다(모바일 4:3, md부터 5:2).
// 이미지는 자르지 않고 전체를 보이며 남는 곳은 연한 회색이다. jsdom은 레이아웃이 없어 구조와 클래스로 확인한다.
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const columnApi = vi.hoisted(() => ({ column: null as unknown }));

vi.mock("@/config/site", () => ({
  site: {
    columnTitle: "교육칼럼",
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

describe("ColumnDetail 배너", () => {
  beforeEach(() => {
    columnApi.column = null;
  });

  it("이미지가 있으면 제목 영역 폭의 배너에 이미지 전체가 보인다", async () => {
    columnApi.column = {
      id: "7",
      title: "제목",
      image_urls: ["https://example.com/a.jpg"],
    };
    renderDetail();
    const banner = await screen.findByRole("img", { name: "제목" });
    expect(banner).toHaveAttribute("src", "https://example.com/a.jpg");
    expect(banner.parentElement).toHaveClass("max-w-content");
    expect(banner).toHaveClass("aspect-4/3", "md:aspect-5/2", "w-full");
    expect(banner).toHaveClass("object-contain", "bg-[#F4F4F4]");
    expect(banner).not.toHaveClass("object-cover");
    expect(banner).not.toHaveClass("h-104");
    expect(banner).not.toHaveClass("md:h-136");
  });

  it("이미지가 없으면 배너 없이 제목만 보인다", async () => {
    columnApi.column = { id: "7", title: "제목" };
    renderDetail();
    expect(
      await screen.findByRole("heading", { name: "제목" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
