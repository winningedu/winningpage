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
    "성장설계(1)",
    "심화탐구(2)",
    "빈 카테고리(0)",
  ]);
  expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
  expect(buttons[1]).toHaveAttribute("aria-pressed", "false");
});

test("카테고리를 고르면 그 카테고리 상품만 보이고 선택 표시가 옮겨 간다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  expect(await screen.findByText("성장설계 1개월")).toBeVisible();
  expect(screen.getByText("심화탐구 묶음")).toBeVisible();

  fireEvent.click(within(nav).getByRole("button", { name: "심화탐구(2)" }));

  expect(
    within(nav).getByRole("button", { name: "심화탐구(2)" }),
  ).toHaveAttribute("aria-pressed", "true");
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
  fireEvent.click(
    await within(nav).findByRole("button", { name: "성장설계(1)" }),
  );
  expect(screen.getByRole("tab", { name: "판매 중(1)" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "숨김(1)" })).toBeVisible();

  fireEvent.click(within(nav).getByRole("button", { name: "빈 카테고리(0)" }));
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
    "정상가(원)",
    "할인율",
    "판매가(원)",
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
    "75,000",
    "10%",
    "67,500",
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
    "10,000",
    "10%",
    "9,000",
    "판매 중",
    "2026. 09. 14",
    "수정",
  ]);
  // 할인이 없는 단품은 할인율과 판매가가 하이픈이다.
  const cells = within(single as HTMLElement)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
  expect(cells.slice(3, 6)).toEqual(["5,000", "-", "-"]);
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

// PRD-01#2.2: 카테고리 옆 수는 판매 중인 상품만 센다. 숨김 상품은 빼고 "전체"에는 수를 붙이지 않는다.
test("PRD-01#2.2 카테고리 옆 수는 판매 중인 상품만 세고 전체에는 수가 없다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  // 성장설계는 표에 2줄이지만 숨김 1줄을 뺀 1이다.
  expect(
    await within(nav).findByRole("button", { name: "성장설계(1)" }),
  ).toBeVisible();
  expect(within(nav).getByRole("button", { name: "전체" })).toBeVisible();
});

// PRD-01#2.2: 이 수는 상태 탭과 카테고리 선택에 따라 바뀌지 않는다.
test("PRD-01#2.2 카테고리 옆 수는 상태 탭을 바꿔도 그대로다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  fireEvent.click(await screen.findByRole("tab", { name: "숨김(1)" }));
  expect(
    within(nav)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["전체", "성장설계(1)", "심화탐구(2)", "빈 카테고리(0)"]);
});

function search(text: string, submit: "button" | "enter" = "button") {
  const input = screen.getByRole("textbox", { name: "상품명 검색" });
  fireEvent.change(input, { target: { value: text } });
  if (submit === "button") {
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
  } else {
    fireEvent.submit(input);
  }
}

// PRD-01#5.2, #5.3: 상품명으로만 찾고 앞뒤 공백을 지우고 대소문자를 가리지 않는다. 검색버튼이나 Enter 로 적용한다.
test("PRD-01#5.3 검색은 상품명 일부를 공백 제거, 대소문자 무시로 찾고 검색버튼이나 Enter 로 적용한다", async () => {
  on("GET", "admin/products", {
    categories,
    items: [
      productRow({ id: "a", name: "Alpha Plan" }),
      productRow({ id: "b", name: "베타 플랜" }),
    ],
  });
  renderProducts();
  await screen.findByText("Alpha Plan");

  // 입력만으로는 거르지 않는다.
  fireEvent.change(screen.getByRole("textbox", { name: "상품명 검색" }), {
    target: { value: "  alPHA " },
  });
  expect(screen.getByText("베타 플랜")).toBeVisible();

  search("  alPHA ");
  expect(screen.getByText("Alpha Plan")).toBeVisible();
  expect(screen.queryByText("베타 플랜")).toBeNull();

  search("플랜", "enter");
  expect(screen.getByText("베타 플랜")).toBeVisible();
  expect(screen.queryByText("Alpha Plan")).toBeNull();
});

// PRD-01#5.2, #2.2: 고른 카테고리 안에서 찾고, 상태 탭 수와 표는 결과를 따르고, 카테고리 옆 수는 따르지 않는다.
test("PRD-01#5.2 검색은 고른 카테고리 안에서 찾고 탭 수는 결과를 따르며 카테고리 옆 수는 그대로다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  await screen.findByRole("tab", { name: "판매 중(3)" });

  search("성장설계");
  expect(screen.getByRole("tab", { name: "판매 중(1)" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "숨김(1)" })).toBeVisible();
  expect(screen.queryByText("심화탐구 묶음")).toBeNull();

  fireEvent.click(within(nav).getByRole("button", { name: "심화탐구(2)" }));
  expect(screen.getByRole("tab", { name: "판매 중(0)" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "숨김(0)" })).toBeVisible();
  expect(
    within(nav)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["전체", "성장설계(1)", "심화탐구(2)", "빈 카테고리(0)"]);
});

// PRD-01#5.2: 결과가 없으면 "검색 결과가 없습니다."를 보이고 결과 수를 화면 낭독기가 읽도록 알린다.
test("PRD-01#5.2 결과가 없으면 검색 결과가 없습니다를 보이고 결과 수를 알린다", async () => {
  renderProducts();
  await screen.findByRole("tab", { name: "판매 중(3)" });

  search("성장설계");
  expect(screen.getByRole("status")).toHaveTextContent("검색 결과 2개");

  search("없는 이름");
  expect(screen.getByText("검색 결과가 없습니다.")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("검색 결과 0개");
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
  await within(nav).findByRole("button", { name: "패키지(0)" });

  expect(within(nav).getAllByRole("list")).toHaveLength(1);
  expect(
    within(nav)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([
    "전체",
    "성장설계(1)",
    "심화탐구(2)",
    "빈 카테고리(0)",
    "패키지(0)",
  ]);
});

// PRD-01#10.1: 소속을 지정한 상품은 상품명 옆에 "코드 | 기관명" 글자 라벨을 보인다. 패키지 줄도 같다.
test("PRD-01#10.1 소속 지정 상품은 상품명 옆에 코드와 기관명 라벨을 보인다", async () => {
  const tenantId = "00000000-0000-4000-8000-0000000000a1";
  on("GET", "admin/products/tenants", {
    items: [{ id: tenantId, code: "WOORI2026", name: "우리은행" }],
  });
  on("GET", "admin/products", {
    categories,
    items: [
      productRow({ name: "단일 소속 상품", tenant_id: tenantId }),
      productRow({
        id: "00000000-0000-4000-8000-000000000009",
        name: "패키지 소속 상품",
        is_bundle: true,
        tenant_id: tenantId,
      }),
    ],
  });
  renderProducts();
  await screen.findByText("단일 소속 상품");
  await waitFor(() =>
    expect(screen.getAllByText("WOORI2026 | 우리은행")).toHaveLength(2),
  );
  for (const row of bodyRows()) {
    const nameCell = within(row).getAllByRole("cell")[2] as HTMLElement;
    expect(nameCell.textContent).toContain("WOORI2026 | 우리은행");
  }
});

test("PRD-01#10.1 소속이 없는 상품은 라벨이 없다", async () => {
  renderProducts();
  await screen.findByText("성장설계 1개월");
  expect(screen.queryByText(/ \| /)).toBeNull();
});

// PRD-01#1.2: 오른쪽 위에 탭, 그 아래 검색줄과 버튼, 그 아래 상품 표가 있다.
test("PRD-01#1.2 오른쪽은 탭 다음 검색줄과 버튼 다음 상품 표 순서다", async () => {
  renderProducts();
  const table = await screen.findByRole("table");
  const tabs = screen.getByRole("tablist");
  const search = screen.getByRole("textbox", { name: "상품명 검색" });
  const searchButton = screen.getByRole("button", { name: "검색" });
  const register = screen.getByRole("button", { name: "상품등록" });
  const follows = (a: Element, b: Element) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(follows(tabs, search)).toBe(true);
  expect(follows(search, searchButton)).toBe(true);
  expect(follows(searchButton, register)).toBe(true);
  expect(follows(register, table)).toBe(true);
});

// 세로로 쌓이는 좁은 화면에서 items-start 때문에 상자가 표 폭을 따라 늘어나지 않아야 한다.
// jsdom은 레이아웃을 계산하지 않으므로 표를 담은 흰 상자의 폭 클래스로 확인한다.
test("좁은 화면에서 목록 상자는 화면 폭을 넘지 않는다", async () => {
  renderProducts();
  const region = await screen.findByRole("region", { name: "상품 목록" });
  const box = region.closest(".bg-white");
  expect(box).not.toBeNull();
  expect(box).toHaveClass("w-full", "min-w-0");
});

// "전체 N건" 줄. 숫자가 따로 감싸져 있어 문단 전체 글자로 찾는다.
const countLines = (root: ParentNode = document.body) =>
  Array.from(root.querySelectorAll("p"))
    .map((p) => p.textContent ?? "")
    .filter((text) => /^전체 .*건$/.test(text));

test("표 위의 전체 건수는 카테고리와 탭으로 걸러진 줄 수다", async () => {
  renderProducts();
  const nav = await screen.findByRole("navigation", { name: "카테고리" });
  await screen.findByRole("table");
  expect(countLines()).toEqual(["전체 3건"]);

  fireEvent.click(screen.getByRole("tab", { name: "숨김(1)" }));
  expect(countLines()).toEqual(["전체 1건"]);

  fireEvent.click(within(nav).getByRole("button", { name: "빈 카테고리(0)" }));
  expect(countLines()).toEqual(["전체 0건"]);
});

test("상품을 불러오는 중에는 전체 건수를 보이지 않는다", () => {
  on("GET", "admin/products", () => new Promise(() => {}));
  renderProducts();
  expect(countLines()).toEqual([]);
});
