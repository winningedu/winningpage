// 상품 목록 화면. 왼쪽 카테고리 목록, 오른쪽 탭과 표(PRD-01#1, #2, #4)를 확인한다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import {
  categories,
  listBody,
  productRow,
  renderProducts,
} from "@/pages/admin/products/testKit";
import { on, resetApi } from "@/pages/admin/shared/fakeApi";

beforeEach(() => {
  resetApi();
  on("GET", "admin/products", listBody());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function bodyRows() {
  return screen.getAllByRole("row").slice(1);
}

test("왼쪽에 제목과 카테고리 목록을 API 순서로 그리고 처음은 전체가 선택된다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  await within(nav).findByRole("button", { name: "전체" });
  expect(screen.getByRole("heading", { name: "상품관리" })).toBeVisible();
  const buttons = within(nav).getAllByRole("button");
  expect(buttons.map((button) => button.textContent)).toEqual([
    "전체",
    "성장설계",
    "심화탐구",
    "빈 카테고리",
  ]);
  expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
  expect(buttons[1]).toHaveAttribute("aria-pressed", "false");
});

test("카테고리를 고르면 그 카테고리 상품만 보이고 선택 표시가 옮겨 간다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  expect(await screen.findByText("성장설계 1개월")).toBeVisible();
  expect(screen.getByText("심화탐구 묶음")).toBeVisible();

  fireEvent.click(within(nav).getByRole("button", { name: "심화탐구" }));

  expect(within(nav).getByRole("button", { name: "심화탐구" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.queryByText("성장설계 1개월")).toBeNull();
  expect(screen.getByText("심화탐구 묶음")).toBeVisible();
  expect(screen.getByText("심화탐구 단품")).toBeVisible();
});

test("탭은 판매 중과 숨김 개수를 보이고 처음은 판매 중이다", async () => {
  renderProducts();
  const selling = await screen.findByRole("tab", { name: "판매 중(3)" });
  const hidden = screen.getByRole("tab", { name: "숨김(1)" });
  expect(selling).toHaveAttribute("aria-selected", "true");
  expect(screen.queryByText("성장설계 3개월")).toBeNull();

  fireEvent.click(hidden);

  expect(hidden).toHaveAttribute("aria-selected", "true");
  expect(screen.getByText("성장설계 3개월")).toBeVisible();
  expect(screen.queryByText("성장설계 1개월")).toBeNull();
});

test("탭 개수는 고른 카테고리 안의 상품만 센다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  fireEvent.click(await within(nav).findByRole("button", { name: "성장설계" }));
  expect(screen.getByRole("tab", { name: "판매 중(1)" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "숨김(1)" })).toBeVisible();

  fireEvent.click(within(nav).getByRole("button", { name: "빈 카테고리" }));
  expect(screen.getByRole("tab", { name: "판매 중(0)" })).toBeVisible();
  expect(screen.getByText("등록된 상품이 없습니다.")).toBeVisible();
});

test("표 칸은 명세 순서이고 정상가, 할인율, 판매가, 상태, 등록일자를 서식에 맞춰 보인다", async () => {
  renderProducts();
  await screen.findByText("성장설계 1개월");
  const headers = screen
    .getAllByRole("columnheader")
    .map((header) => header.textContent);
  expect(headers).toEqual([
    "추천배지",
    "카테고리",
    "상품명",
    "정상가",
    "할인율",
    "판매가",
    "상태",
    "등록일자",
    "관리하기",
  ]);

  const [first, bundle, single] = bodyRows();
  expect(
    within(first as HTMLElement)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual([
    "ON",
    "성장설계",
    "성장설계 1개월",
    "75,000원",
    "10%",
    "67,500원",
    "판매 중",
    "2026. 09. 14",
    "수정",
  ]);
  expect(
    within(bundle as HTMLElement)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual([
    "ON",
    "심화탐구",
    "심화탐구 묶음",
    "10,000원",
    "10%",
    "9,000원",
    "판매 중",
    "2026. 09. 14",
    "수정",
  ]);
  // 할인이 없는 단품은 할인율과 판매가가 하이픈이다.
  const cells = within(single as HTMLElement)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
  expect(cells.slice(3, 6)).toEqual(["5,000원", "-", "-"]);
});

test("패키지 줄의 상품명은 첫 구성 상품 이름 뒤에 외 N개를 붙인다", async () => {
  const component = (component_product_id: string | null) => ({
    program_key: "growth",
    component_product_id,
    duration_months: 1,
    session_quota: null,
    list_price: 0,
  });
  const single = (id: string, name: string) => productRow({ id, name });
  const bundle = (id: string, name: string, ids: (string | null)[]) =>
    productRow({ id, name, is_bundle: true, components: ids.map(component) });
  on("GET", "admin/products", {
    categories,
    items: [
      single("s1", "[이용권] 위닝 학습진단"),
      single("s2", "성장설계 1개월"),
      bundle("b1", "묶음 넷", ["s1", "s2", "s2", "s2"]),
      bundle("b2", "묶음 하나", ["s2"]),
      // 구성 상품 id 가 없는 옛 패키지는 저장된 이름을 보인다.
      bundle("b3", "옛 부산 패키지", [null, null]),
    ],
  });
  renderProducts("/admin/products", true);
  await screen.findByRole("table");
  expect(
    bodyRows()
      .slice(2)
      .map((row) => within(row).getAllByRole("cell")[2]?.textContent),
  ).toEqual([
    "[이용권] 위닝 학습진단 외 3개",
    "성장설계 1개월",
    "옛 부산 패키지",
  ]);
});

test("카테고리 이름 옆에 상품 개수를 보이지 않는다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  expect(nav.textContent).not.toMatch(/\d/);
});

test("조회가 실패하면 표 대신 오류 문구를 보이고 가짜 행을 그리지 않는다", async () => {
  on("GET", "admin/products", () => {
    throw new Error("boom");
  });
  renderProducts();
  expect(
    await screen.findByText("상품 목록을 불러오지 못했어요."),
  ).toBeVisible();
  await waitFor(() => expect(screen.queryAllByRole("row")).toHaveLength(0));
});

// PRD-01#2.6: 목록 판의 두 단 구조("서비스" 아래 "ㄴ" 하위 항목)는 따르지 않는다.
test("왼쪽 목록은 패키지 카테고리까지 카테고리만 한 단으로 늘어놓는다", async () => {
  on(
    "GET",
    "admin/products",
    listBody({
      categories: [
        ...categories,
        { key: "package", name: "패키지", description: null },
      ],
    }),
  );
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  await within(nav).findByRole("button", { name: "패키지" });

  expect(within(nav).getAllByRole("list")).toHaveLength(1);
  expect(
    within(nav)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["전체", "성장설계", "심화탐구", "빈 카테고리", "패키지"]);
});
