// 단일 상품 수정 화면(PRD-03#1, #3). 추천배지 ON, OFF 선택과 등록, 뒤로가기, 없는 상품과 묶음 상품 안내를 확인한다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import {
  listBody,
  productRow,
  renderProducts,
} from "@/pages/admin/products/testKit";
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/shared/fakeApi";

const SINGLE = "/admin/products/00000000-0000-4000-8000-000000000001/edit";
const SINGLE_PATCH = "admin/products/00000000-0000-4000-8000-000000000001";
const BUNDLE = "/admin/products/00000000-0000-4000-8000-000000000003/edit";

beforeEach(() => {
  resetApi();
  on("GET", "admin/products", listBody());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

test("제목은 단일 상품이고 추천배지는 라디오 그룹이며 저장된 값이 선택돼 있다", async () => {
  renderProducts(SINGLE);
  expect(
    await screen.findByRole("heading", { name: "단일 상품" }),
  ).toBeVisible();
  const group = screen.getByRole("radiogroup", { name: "추천배지" });
  expect(group).toBeVisible();
  expect(screen.getByRole("radio", { name: "ON" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(screen.getByRole("radio", { name: "OFF" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
});

test("OFF 를 누르면 선택만 바뀌고 요청은 하지 않는다", async () => {
  renderProducts(SINGLE);
  fireEvent.click(await screen.findByRole("radio", { name: "OFF" }));
  expect(screen.getByRole("radio", { name: "OFF" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(screen.getByRole("radio", { name: "ON" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(0);
});

test("등록은 고른 값을 PATCH 로 보내고 알림, 목록 재조회 뒤 목록으로 돌아간다", async () => {
  on("PATCH", SINGLE_PATCH, productRow({ is_recommended: false }));
  const { router } = renderProducts(SINGLE);
  fireEvent.click(await screen.findByRole("radio", { name: "OFF" }));
  fireEvent.click(screen.getByRole("button", { name: "등록" }));

  await waitFor(() => expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(1));
  expect(callsTo("PATCH", SINGLE_PATCH)[0]?.options.json).toMatchObject({
    is_recommended: false,
  });
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/products"),
  );
  expect(await screen.findByText("저장 완료")).toBeVisible();
  await waitFor(() =>
    expect(callsTo("GET", "admin/products").length).toBeGreaterThanOrEqual(2),
  );
});

test("저장이 실패하면 알림을 띄우고 이 화면에 남는다", async () => {
  on("PATCH", SINGLE_PATCH, () => {
    throw new FakeApiError(500, "INTERNAL");
  });
  const { router } = renderProducts(SINGLE);
  fireEvent.click(await screen.findByRole("button", { name: "등록" }));

  expect((await screen.findAllByText("상품 저장 실패")).length).toBeGreaterThan(
    0,
  );
  expect(router.state.location.pathname).toBe(SINGLE);
});

test("뒤로가기는 저장하지 않고 목록으로 돌아간다", async () => {
  const { router } = renderProducts(SINGLE);
  fireEvent.click(await screen.findByRole("radio", { name: "OFF" }));
  fireEvent.click(screen.getByRole("button", { name: "뒤로가기" }));

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/products"),
  );
  expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(0);
});

test("view 권한이면 등록 버튼이 없고 뒤로가기는 남는다", async () => {
  renderProducts(SINGLE, false);
  await screen.findByRole("heading", { name: "단일 상품" });
  expect(screen.queryByRole("button", { name: "등록" })).toBeNull();
  expect(screen.getByRole("button", { name: "뒤로가기" })).toBeVisible();
  expect(screen.getByRole("radio", { name: "OFF" })).toBeDisabled();
});

test.each([
  ["없는 상품", "/admin/products/00000000-0000-4000-8000-0000000000ff/edit"],
  ["묶음 상품", BUNDLE],
])("%s 주소는 안내 문구와 목록 링크를 보인다", async (_name, path) => {
  renderProducts(path);
  expect(
    await screen.findByText("수정할 수 있는 상품이 아니에요."),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "목록으로" })).toHaveAttribute(
    "href",
    "/admin/products",
  );
  expect(screen.queryByRole("radiogroup")).toBeNull();
});
