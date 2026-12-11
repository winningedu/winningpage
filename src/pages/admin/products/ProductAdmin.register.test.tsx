// 상품등록 진입과 단일 상품 등록 화면(PRD-01#6, PRD-02).

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { on, resetApi } from "@/pages/admin/shared/fakeApi";
import { listBody, renderProducts } from "./testKit";

beforeEach(() => {
  resetApi();
  on("GET", "admin/products", listBody());
});

describe("상품등록 버튼", () => {
  test("누르면 단일 상품과 패키지 상품 두 칸이 펼쳐지고, 단일 상품은 새 창 링크다", async () => {
    renderProducts();
    const open = await screen.findByRole("button", { name: "상품등록" });
    expect(open).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "단일 상품" })).toBeNull();

    fireEvent.click(open);

    expect(open).toHaveAttribute("aria-expanded", "true");
    const single = screen.getByRole("link", { name: "단일 상품" });
    expect(single).toHaveAttribute("href", "/admin/products/new");
    expect(single).toHaveAttribute("target", "_blank");
    // 패키지 상품 등록으로 가는 길은 정해지지 않아(PRD-Q5) 칸만 둔다.
    expect(screen.getByRole("button", { name: "패키지 상품" })).toBeDisabled();
  });

  test("view 권한이면 상품등록 버튼이 없다", async () => {
    renderProducts("/admin/products", false);
    await screen.findByText("성장설계 1개월");
    expect(screen.queryByRole("button", { name: "상품등록" })).toBeNull();
  });
});
