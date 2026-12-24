// 미리보기의 배너는 공개 상세 페이지와 같은 구조(제목 영역 폭, 5:2, 이미지 전체 표시)다.
// 교육칼럼이 아닌 배치(FAQ, 합격사례)는 첫 이미지를 그대로 쓴다.
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/config/site", () => ({
  site: { columnTitle: "교육칼럼" },
}));
vi.mock("@/components/editor/BlockEditor", () => ({
  isEmptyDocument: () => true,
}));
vi.mock("@/components/column/ColumnBody", () => ({
  default: () => <div />,
  getContentBlocks: () => [],
}));

import ColumnPreviewModal from "@/components/editor/ColumnPreviewModal";

describe("ColumnPreviewModal 배너", () => {
  it("공개 페이지처럼 이미지 전체가 보이는 배너를 보여 준다", () => {
    render(
      <ColumnPreviewModal
        open
        onClose={() => {}}
        post={{ title: "제목", image_urls: ["https://example.com/a.jpg"] }}
      />,
    );
    const banner = screen.getByRole("img", { name: "제목" });
    expect(banner).toHaveAttribute("src", "https://example.com/a.jpg");
    expect(banner.parentElement).toHaveClass("max-w-content");
    expect(banner).toHaveClass("aspect-5/2", "w-full");
    expect(banner).toHaveClass("object-contain", "bg-[#F4F4F4]");
    expect(banner).not.toHaveClass("object-cover");
    expect(banner).not.toHaveClass("h-64");
    expect(banner).not.toHaveClass("sm:h-80");
  });
});
