// removable 인 image 필드는 올린 이미지를 폼에서 지울 수 있다.
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AdminForm } from "@/pages/admin/shared/AdminEngine";

const URL_VALUE = "https://example.com/banner.jpg";

function renderForm(removable: boolean, value: string) {
  const { container } = render(
    <AdminForm
      config={
        {
          title: "테스트",
          table: "t",
          order: "id",
          columns: [],
          fields: [
            {
              key: "f",
              label: "배너",
              type: "image",
              hideUrlInput: true,
              removable,
            },
          ],
        } as never
      }
      mode="edit"
      row={{ id: "r1", f: value } as never}
      onCancel={() => {}}
      onSave={vi.fn()}
      onUpload={(async () => []) as never}
      onRemoveFiles={() => {}}
    />,
  );
  return { container };
}

afterEach(cleanup);

describe("AdminForm image 필드 삭제 버튼", () => {
  test("값이 있으면 보이고, 누르면 이미지가 비워진다", () => {
    const { container } = renderForm(true, URL_VALUE);
    expect(container.querySelector(`img[src="${URL_VALUE}"]`)).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("이미지 없음")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "삭제" })).toBeNull();
  });

  test("값이 없으면 보이지 않는다", () => {
    renderForm(true, "");
    expect(screen.queryByRole("button", { name: "삭제" })).toBeNull();
  });

  test("removable 이 아닌 image 필드에는 없다", () => {
    renderForm(false, URL_VALUE);
    expect(screen.queryByRole("button", { name: "삭제" })).toBeNull();
  });
});
