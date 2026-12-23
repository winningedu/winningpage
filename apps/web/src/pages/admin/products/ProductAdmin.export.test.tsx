// 엑셀 내려받기 대화상자(PRD-01#7). 항목 선택, 내려받기 버튼 상태, 보이는 행과 고른 칸으로 파일을 만드는지 확인한다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);
vi.mock("@/pages/admin/products/exportRows", async (importActual) => ({
  ...(await importActual<typeof import("@/pages/admin/products/exportRows")>()),
  downloadProductsXlsx: vi.fn(),
}));

import { downloadProductsXlsx } from "@/pages/admin/products/exportRows";
import { listBody, renderProducts } from "@/pages/admin/products/testKit";
import { on, resetApi } from "@/pages/admin/shared/fakeApi";

const COLUMN_LABELS = [
  "추천배지",
  "카테고리",
  "상품명",
  "정상가",
  "할인율",
  "판매가",
  "상태",
  "등록일자",
];
const DIALOG_NAME = "내려받을 항목 선택";

beforeEach(() => {
  resetApi();
  vi.mocked(downloadProductsXlsx).mockClear();
  on("GET", "admin/products", listBody());
});

async function openDialog() {
  fireEvent.click(
    await screen.findByRole("button", { name: "엑셀 다운로드 > 항목 선택" }),
  );
  return screen.findByRole("dialog", { name: DIALOG_NAME });
}

test("view 권한에서도 엑셀 다운로드 버튼이 보인다", async () => {
  renderProducts("/admin/products", false);
  expect(
    await screen.findByRole("button", { name: "엑셀 다운로드 > 항목 선택" }),
  ).toBeVisible();
});

test("대화상자는 8개 칸을 모두 체크한 채 보이고 관리하기는 없다", async () => {
  renderProducts();
  const dialog = await openDialog();
  const boxes = within(dialog).getAllByRole("checkbox");
  expect(boxes).toHaveLength(8);
  for (const label of COLUMN_LABELS) {
    expect(within(dialog).getByRole("checkbox", { name: label })).toBeChecked();
  }
  expect(
    within(dialog).queryByRole("checkbox", { name: "관리하기" }),
  ).toBeNull();
  expect(
    within(dialog).getByRole("button", { name: "내려받기" }),
  ).toBeEnabled();
});

test("모두 해제하면 내려받기가 비활성이다", async () => {
  renderProducts();
  const dialog = await openDialog();
  for (const label of COLUMN_LABELS) {
    fireEvent.click(within(dialog).getByRole("checkbox", { name: label }));
  }
  expect(
    within(dialog).getByRole("button", { name: "내려받기" }),
  ).toBeDisabled();
});

test("내려받기는 지금 보이는 카테고리와 탭의 행을 고른 칸만 표 순서로 만들고 닫는다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  fireEvent.click(
    await within(nav).findByRole("button", { name: "심화탐구(2)" }),
  );
  const dialog = await openDialog();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "추천배지" }));
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "카테고리" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "내려받기" }));

  expect(downloadProductsXlsx).toHaveBeenCalledTimes(1);
  const rows = vi.mocked(downloadProductsXlsx).mock.calls[0]?.[0];
  expect(rows?.[0]).toEqual([
    "상품명",
    "정상가",
    "할인율",
    "판매가",
    "상태",
    "등록일자",
  ]);
  // 심화탐구 판매 중 2행(묶음, 단품)만이다.
  expect(rows?.slice(1).map((row) => row[0])).toEqual([
    "심화탐구 묶음",
    "심화탐구 단품",
  ]);
  expect(rows?.[2]?.slice(1, 4)).toEqual([5000, null, null]);
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: DIALOG_NAME })).toBeNull(),
  );
});

test("숨김 탭에서는 숨김 행만 내려받는다", async () => {
  renderProducts();
  fireEvent.click(await screen.findByRole("tab", { name: "숨김(1)" }));
  const dialog = await openDialog();
  fireEvent.click(within(dialog).getByRole("button", { name: "내려받기" }));

  const rows = vi.mocked(downloadProductsXlsx).mock.calls[0]?.[0];
  expect(rows).toHaveLength(2);
  expect(rows?.[1]?.[2]).toBe("성장설계 3개월");
});

// PRD-01#5.2: 엑셀 내려받기는 검색 결과를 따른다.
test("PRD-01#5.2 내려받기는 검색 결과의 행만 만든다", async () => {
  renderProducts();
  await screen.findByRole("tab", { name: "판매 중(3)" });
  fireEvent.change(screen.getByRole("textbox", { name: "상품명 검색" }), {
    target: { value: "묶음" },
  });
  fireEvent.click(screen.getByRole("button", { name: "검색" }));
  const dialog = await openDialog();
  fireEvent.click(within(dialog).getByRole("button", { name: "내려받기" }));

  const rows = vi.mocked(downloadProductsXlsx).mock.calls[0]?.[0];
  expect(rows).toHaveLength(2);
  expect(rows?.[1]?.[2]).toBe("심화탐구 묶음");
});

test("닫기는 내려받지 않고 닫는다", async () => {
  renderProducts();
  const dialog = await openDialog();
  fireEvent.click(within(dialog).getByRole("button", { name: "닫기" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: DIALOG_NAME })).toBeNull(),
  );
  expect(downloadProductsXlsx).not.toHaveBeenCalled();
});
