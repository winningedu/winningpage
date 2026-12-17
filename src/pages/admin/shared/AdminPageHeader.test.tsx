// AdminPageHeader: 매출/결제관리 화면이 함께 쓰는 페이지 머리(h1, 설명, 동작 칸).

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";

afterEach(cleanup);

describe("AdminPageHeader", () => {
  test("제목을 h1 하나로 보인다", () => {
    render(<AdminPageHeader title="일일 정산" />);

    expect(
      screen.getByRole("heading", { level: 1, name: "일일 정산" }),
    ).toBeTruthy();
    expect(screen.getAllByRole("heading")).toHaveLength(1);
  });

  test("설명은 받았을 때만 문단으로 보인다", () => {
    const { container, rerender } = render(
      <AdminPageHeader title="월별 정산" />,
    );
    expect(container.querySelector("p")).toBeNull();

    rerender(<AdminPageHeader title="월별 정산" description="설명 문장" />);
    expect(screen.getByText("설명 문장").tagName).toBe("P");
  });

  test("동작을 받으면 제목 뒤 동작 칸에 둔다", () => {
    render(
      <AdminPageHeader
        title="월별 정산"
        actions={<button type="button">엑셀</button>}
      />,
    );

    const heading = screen.getByRole("heading", { level: 1 });
    const button = screen.getByRole("button", { name: "엑셀" });
    expect(
      heading.compareDocumentPosition(button) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(heading.parentElement?.contains(button)).toBe(false);
  });
});
