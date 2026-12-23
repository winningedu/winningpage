// 칼럼 상세의 상단 배너는 banner_image_url 만 쓴다. 제목 영역 폭의 5:2 틀에 이미지를 자르지 않고 보이며
// 남는 곳은 연한 회색이다. jsdom은 레이아웃이 없어 구조와 클래스로 확인한다.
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

  it("배너 주소가 있으면 제목 영역 폭의 5:2 배너에 이미지 전체가 보인다", async () => {
    columnApi.column = {
      id: "7",
      title: "제목",
      image_urls: ["https://example.com/thumb.jpg"],
      banner_image_url: "https://example.com/banner.jpg",
    };
    renderDetail();
    const banner = await screen.findByRole("img", { name: "제목" });
    expect(banner).toHaveAttribute("src", "https://example.com/banner.jpg");
    expect(banner.parentElement).toHaveClass("max-w-content");
    expect(banner).toHaveClass("aspect-5/2", "w-full", "rounded-xl");
    expect(banner).toHaveClass("object-contain", "bg-[#F4F4F4]");
    expect(banner).not.toHaveClass("aspect-4/3");
    expect(banner).not.toHaveClass("object-cover");
  });

  it("썸네일만 있으면 상단에 이미지도 회색 블록도 없이 제목만 보인다", async () => {
    columnApi.column = {
      id: "7",
      title: "제목",
      image_urls: ["https://example.com/thumb.jpg"],
    };
    renderDetail();
    const heading = await screen.findByRole("heading", { name: "제목" });
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(heading.closest(".bg-\\[\\#F4F4F4\\]")).toBeNull();
    expect(heading.closest("section")).toHaveClass("mt-16", "md:mt-25");
  });
});
