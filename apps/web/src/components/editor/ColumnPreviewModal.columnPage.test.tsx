// 교육칼럼 미리보기는 공개 상세 페이지와 같은 글 영역을 쓴다. jsdom은 레이아웃이 없어 구조와 클래스로 확인한다.
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/config/site", () => ({
  site: { columnTitle: "교육칼럼", features: { columnVideo: false } },
}));
const editor = vi.hoisted(() => ({ empty: false }));
vi.mock("@/components/editor/BlockEditor", () => ({
  isEmptyDocument: () => editor.empty,
}));
vi.mock("@/components/column/ColumnBody", () => ({
  default: () => <div />,
  getContentBlocks: () => [],
  hasBlockContent: () => false,
}));

import type { ColumnBodyPost } from "@winning/shared/board/columns.js";
import ColumnPreviewModal from "@/components/editor/ColumnPreviewModal";

function renderPreview(post: ColumnBodyPost) {
  render(
    <ColumnPreviewModal
      open
      onClose={() => {}}
      post={post}
      previewAsColumnPage
    />,
  );
}

describe("ColumnPreviewModal 교육칼럼 미리보기", () => {
  it("제목 영역과 팝업이 공개 페이지와 같은 max-w-content 폭이다", () => {
    renderPreview({ title: "제목" });

    const heading = screen.getByRole("heading", { name: "제목" });
    expect(heading.closest(".max-w-content")).toHaveClass("px-5", "sm:px-8");
    const popup = screen.getByRole("dialog");
    expect(popup).toHaveClass("max-w-content");
    expect(popup).not.toHaveClass("max-w-5xl");
  });

  it("게시판 이름은 링크가 아닌 글자다", () => {
    renderPreview({ title: "제목" });

    expect(screen.getByText("교육칼럼")).toHaveClass("text-accent");
    expect(screen.queryByRole("link", { name: "교육칼럼" })).toBeNull();
  });

  it("공유 아이콘은 자리만 차지하고 누를 수 없으며 보조기기에 숨긴다", () => {
    renderPreview({ title: "제목" });

    const row = screen.getByRole("heading", { name: "제목" })
      .parentElement as HTMLElement;
    const icon = row.lastElementChild as Element;
    expect(icon).toHaveClass("h-12", "w-12", "shrink-0");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon.querySelector("svg")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "공유하기" })).toBeNull();
    expect(row.querySelector("button")).toBeNull();
  });

  it("제목이 비면 (제목 없음)을 보여 준다", () => {
    renderPreview({ title: "" });

    expect(
      screen.getByRole("heading", { name: "(제목 없음)" }),
    ).toBeInTheDocument();
  });

  it("본문이 비면 본문이 비어 있습니다.를 보여 준다", () => {
    editor.empty = true;
    renderPreview({ title: "제목" });

    expect(screen.getByText("본문이 비어 있습니다.")).toBeInTheDocument();
    editor.empty = false;
  });

  it("배너가 없으면 썸네일이 있어도 상단 이미지와 회색 블록이 없다", () => {
    renderPreview({
      title: "제목",
      image_urls: ["https://example.com/thumb.jpg"],
    });

    const heading = screen.getByRole("heading", { name: "제목" });
    expect(screen.queryByRole("img")).toBeNull();
    expect(heading.closest(".bg-\\[\\#F4F4F4\\]")).toBeNull();
    expect(heading.closest("section")).toHaveClass("mt-16", "md:mt-25");
  });

  it("재생할 수 없는 연결주소는 바로가기로 보인다", () => {
    renderPreview({ title: "제목", link_url: "https://example.com/post" });

    expect(screen.getByRole("link", { name: "바로가기" })).toHaveAttribute(
      "href",
      "https://example.com/post",
    );
  });
});

describe("ColumnPreviewModal 그 밖의 게시판 미리보기", () => {
  it("previewAsColumnPage 가 없으면 기존 배치 그대로다", () => {
    render(
      <ColumnPreviewModal
        open
        onClose={() => {}}
        post={{ title: "제목", link_url: "https://example.com/post" }}
        label="FAQ"
      />,
    );

    const popup = screen.getByRole("dialog");
    expect(popup).toHaveClass("max-w-5xl");
    expect(popup).not.toHaveClass("max-w-content");
    const heading = screen.getByRole("heading", { name: "제목" });
    expect(heading.parentElement).toHaveClass("max-w-208");
    expect(heading.closest(".bg-\\[\\#F4F4F4\\]")).toBeNull();
    expect(screen.queryByRole("link", { name: "바로가기" })).toBeNull();
  });
});
