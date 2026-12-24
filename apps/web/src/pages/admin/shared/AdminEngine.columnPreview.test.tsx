// 교육칼럼 편집 폼의 "미리보기"는 작성 중인 연결주소까지 담아 공개 페이지 모양으로 연다.
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("@/components/editor/BlockEditor", () => ({
  default: () => <div />,
  isEmptyDocument: () => true,
}));

import { boardConfigs } from "@/pages/admin/configs/board";
import { AdminForm } from "@/pages/admin/shared/AdminEngine";

afterEach(cleanup);

function contentFields() {
  const galleries = boardConfigs.galleries as unknown as {
    fields: { key: string }[];
  };
  return galleries.fields.filter((f) => ["title", "content"].includes(f.key));
}

describe("교육칼럼 편집 폼 미리보기", () => {
  test("연결주소의 바로가기를 공개 페이지 모양으로 보여 준다", () => {
    const galleries = boardConfigs.galleries as unknown as {
      fields: { key: string }[];
    };
    const fields = galleries.fields.filter((f) =>
      ["title", "content", "link_url"].includes(f.key),
    );
    render(
      <AdminForm
        config={{ ...galleries, fields } as never}
        mode="create"
        row={null}
        createDefaults={{
          title: "제목",
          link_url: "https://example.com/post",
        }}
        onCancel={() => {}}
        onSave={vi.fn()}
        onUpload={(async () => null) as never}
        onRemoveFiles={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "미리보기" }));

    expect(screen.getByRole("link", { name: "바로가기" })).toHaveAttribute(
      "href",
      "https://example.com/post",
    );
    expect(screen.getByRole("dialog")).toHaveClass("max-w-content");
  });
});

describe("교육칼럼 편집 폼 미리보기의 상단 배너", () => {
  test("작성 중인 배너 이미지를 보여 준다", () => {
    render(
      <AdminForm
        config={{ ...boardConfigs.galleries, fields: contentFields() } as never}
        mode="create"
        row={null}
        createDefaults={{
          title: "제목",
          banner_image_url: "https://example.com/banner.jpg",
        }}
        onCancel={() => {}}
        onSave={vi.fn()}
        onUpload={(async () => null) as never}
        onRemoveFiles={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "미리보기" }));

    expect(screen.getByRole("img", { name: "제목" })).toHaveAttribute(
      "src",
      "https://example.com/banner.jpg",
    );
  });
});
