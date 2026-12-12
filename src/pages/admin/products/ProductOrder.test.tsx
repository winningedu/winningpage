// 이용신청 페이지 노출 순서 창(PRD-ORD.1, PRD-ORD.2). 정본은 PRD-상품-관리.md 의 "이용신청 페이지 노출 순서".

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { listBody, renderProducts } from "@/pages/admin/products/testKit";
import { on, resetApi } from "@/pages/admin/shared/fakeApi";

const TENANT = "00000000-0000-4000-8000-0000000000c1";

const orderBody = {
  categories: [
    {
      key: "growth",
      name: "성장설계",
      products: [
        { id: "g1", name: "성장설계 1개월", tenant_id: null },
        { id: "g2", name: "성장설계 3개월", tenant_id: null },
      ],
    },
    {
      key: "inquiry",
      name: "심화탐구",
      products: [{ id: "i1", name: "심화탐구 전용", tenant_id: TENANT }],
    },
  ],
};

beforeEach(() => {
  resetApi();
  on("GET", "admin/products", listBody());
  on("GET", "admin/products/order", orderBody);
  on("GET", "admin/products/tenants", {
    items: [{ id: TENANT, code: "A01", name: "위닝고" }],
  });
});

async function openWindow() {
  renderProducts();
  fireEvent.click(await screen.findByRole("button", { name: "노출 순서" }));
  const dialog = await screen.findByRole("dialog", { name: "노출 순서" });
  await within(dialog).findByText("성장설계 1개월");
  return dialog;
}

// 브라우저는 누른 버튼에 초점을 둔다. fireEvent 는 옮기지 않아 직접 둔다.
function press(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
}

// 창에 보이는 순서대로의 상품 이름.
const productNames = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByTestId("order-product-name")
    .map((node) => node.textContent);

const categoryNames = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole("heading", { level: 3 })
    .map((node) => node.textContent);

test("PRD-ORD.1 view 권한이면 노출 순서 버튼이 없다", async () => {
  renderProducts("/admin/products", false);
  expect(await screen.findByText("성장설계 1개월")).toBeVisible();
  expect(screen.queryByRole("button", { name: "노출 순서" })).toBeNull();
});

test("PRD-ORD.1 순서 창은 검색과 탭 없이 카테고리와 그 안의 상품을 보여준다", async () => {
  const dialog = await openWindow();
  expect(categoryNames(dialog)).toEqual(["성장설계", "심화탐구"]);
  expect(productNames(dialog)).toEqual([
    "성장설계 1개월",
    "성장설계 3개월",
    "심화탐구 전용",
  ]);
  expect(await within(dialog).findByText("A01 | 위닝고")).toBeVisible();
  expect(within(dialog).queryByRole("tab")).toBeNull();
  expect(within(dialog).queryByRole("textbox")).toBeNull();
});

test("PRD-ORD.1 아래로와 위로는 상품을 옮기고 초점은 그 행의 같은 버튼에 남는다", async () => {
  const dialog = await openWindow();
  const down = within(dialog).getByRole("button", {
    name: "성장설계 1개월 아래로",
  });
  press(down);
  expect(productNames(dialog).slice(0, 2)).toEqual([
    "성장설계 3개월",
    "성장설계 1개월",
  ]);
  expect(down).toHaveFocus();
  // 끝에 닿은 버튼은 눌러도 그대로고 초점을 잃지 않는다.
  expect(down).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(down);
  expect(productNames(dialog)[1]).toBe("성장설계 1개월");

  const up = within(dialog).getByRole("button", {
    name: "성장설계 1개월 위로",
  });
  press(up);
  expect(productNames(dialog)[0]).toBe("성장설계 1개월");
  expect(up).toHaveFocus();
});

test("PRD-ORD.1 카테고리도 위로와 아래로로 옮긴다", async () => {
  const dialog = await openWindow();
  const up = within(dialog).getByRole("button", {
    name: "심화탐구 카테고리 위로",
  });
  press(up);
  expect(categoryNames(dialog)).toEqual(["심화탐구", "성장설계"]);
  expect(productNames(dialog)[0]).toBe("심화탐구 전용");
  expect(up).toHaveFocus();
});

// PRD-01#5.4: 거른 표에서는 순서를 바꿀 수 없다. 표에는 순서 조작이 아예 없고 순서 창이 유일한 곳이다.
test("PRD-01#5.4 상품 표에는 순서를 바꾸는 조작이 없다", async () => {
  renderProducts();
  const table = await screen.findByRole("table");
  await within(table).findByText("성장설계 1개월");
  expect(
    within(table).queryByRole("button", { name: /위로|아래로|순서/ }),
  ).toBeNull();
  expect(table.querySelector("[draggable='true']")).toBeNull();
});
