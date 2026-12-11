// 패키지 상품 등록과 수정 화면(PRD-04, PRD-04-1).

import "@testing-library/jest-dom/vitest";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { listBody, renderProducts } from "@/pages/admin/products/testKit";
import { on, resetApi } from "@/pages/admin/shared/fakeApi";

beforeEach(() => {
  resetApi();
  on("GET", "admin/products", listBody());
});

async function openForm() {
  const view = renderProducts("/admin/products/new-package");
  await screen.findByRole("heading", { name: "패키지 상품" });
  return view;
}

describe("패키지 상품 등록 화면", () => {
  test("화면 제목은 패키지 상품이다", async () => {
    await openForm();
    expect(
      screen.getByRole("heading", { name: "패키지 상품" }),
    ).toBeInTheDocument();
  });
});
