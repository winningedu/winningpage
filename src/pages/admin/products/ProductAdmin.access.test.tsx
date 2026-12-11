// 상품 화면의 쓰기 권한. view 권한이면 수정 링크와 쓰기 버튼을 감추고 읽기 동작은 남긴다.

import "@testing-library/jest-dom/vitest";
import { screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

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

test("edit 권한이면 단일 상품 행에만 수정 링크가 있고 묶음 행은 비어 있다", async () => {
  renderProducts("/admin/products", true);
  const links = await screen.findAllByRole("link", { name: "수정" });
  // 판매 중 3행 중 묶음 1행을 뺀 2행이다.
  expect(links).toHaveLength(2);
  expect(links[0]).toHaveAttribute(
    "href",
    "/admin/products/00000000-0000-4000-8000-000000000001/edit",
  );
});

test("view 권한이면 수정 링크가 없고 표는 그대로 보인다", async () => {
  renderProducts("/admin/products", false);
  expect(await screen.findByText("성장설계 1개월")).toBeVisible();
  expect(screen.queryByRole("link", { name: "수정" })).toBeNull();
});
