// 패키지 상품 등록과 수정 화면(PRD-04, PRD-04-1).

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import {
  listBody,
  productRow,
  renderProducts,
} from "@/pages/admin/products/testKit";
import { callsTo, on, resetApi } from "@/pages/admin/shared/fakeApi";

beforeEach(() => {
  resetApi();
  on("GET", "admin/products", listBody());
});

const tenants = {
  items: [
    {
      id: "00000000-0000-4000-8000-0000000000a1",
      code: "HANA2026",
      name: "하나은행",
    },
    {
      id: "00000000-0000-4000-8000-0000000000a2",
      code: "WOORI2026",
      name: "우리은행",
    },
  ],
};

async function openScope() {
  on("GET", "admin/products/tenants", tenants);
  await openForm();
  fireEvent.click(screen.getByRole("checkbox", { name: "커스텀하기" }));
  await waitFor(() =>
    expect(callsTo("GET", "admin/products/tenants")).toHaveLength(1),
  );
}
const scopeInput = () => screen.getByRole("combobox", { name: "소속" });
// Base UI 는 inputType 이 없는 입력을 자동 채움으로 본다.
const search = (value: string) => {
  fireEvent.focus(scopeInput());
  fireEvent.input(scopeInput(), {
    target: { value },
    inputType: "insertText",
  });
};
const options = () =>
  screen
    .queryAllByRole("option", { hidden: false })
    .filter((option) => option.closest("[role=listbox]"))
    .map((option) => option.textContent);
const tenantChips = () =>
  Array.from(
    document.querySelectorAll("[data-tenant-chip]"),
    (chip) => chip.textContent,
  );

const posted = () =>
  callsTo("POST", "admin/products/packages").map((call) => call.options.json);

const change = (label: string, value: string) =>
  fireEvent.change(input(label), { target: { value } });

// 필수 칸을 모두 채운다. 심화탐구를 먼저 고르고 성장설계를 증정으로 넣는다.
function fillPackage() {
  change("카테고리(필수)", "growth");
  change(
    "패키지 상품명(필수)",
    "부산캠퍼스 특별할인 학습관리 서비스(1개월이용권)",
  );
  change("정상가(원) (필수)", "9900");
  change("판매가격(원) (필수)", "9900");
  fireEvent.click(components());
  pick("심화탐구 단품");
  pick("성장설계 1개월");
  const inquiry = component("심화탐구 단품");
  type(inquiry, "이용기간(개월)", "1");
  type(inquiry, "횟수", "2");
  type(inquiry, "개별 정가(원) (필수)", "5000");
  const growth = component("성장설계 1개월");
  type(growth, "횟수", "1");
  type(growth, "개별 정가(원) (필수)", "0");
}

async function openForm() {
  const view = renderProducts("/admin/products/new-package");
  await screen.findByRole("heading", { name: "패키지 상품" });
  return view;
}

const input = (label: string) => screen.getByLabelText(label);
const picker = () => screen.getByRole("group", { name: "상품구성 선택" });
const components = () =>
  screen.getByRole("button", { name: /상품구성\(필수\)/ });
const checkbox = (name: string) =>
  within(picker()).getByRole("checkbox", { name });
const pick = (name: string) => fireEvent.click(checkbox(name));
const component = (name: string) => screen.getByRole("group", { name });
const type = (row: HTMLElement, label: string, value: string) =>
  fireEvent.change(within(row).getByLabelText(label), { target: { value } });
const chips = () =>
  Array.from(
    components().querySelectorAll("[data-chip]"),
    (chip) => chip.textContent,
  );

describe("패키지 상품 등록 화면", () => {
  test("화면 제목은 패키지 상품이다", async () => {
    await openForm();
    expect(
      screen.getByRole("heading", { name: "패키지 상품" }),
    ).toBeInTheDocument();
  });

  test("카테고리는 단일 상품처럼 만들어 둔 카테고리를 고르고 패키지로 고정하지 않는다", async () => {
    await openForm();
    const category = input("카테고리(필수)");
    expect(category).toBeEnabled();
    expect(category).toHaveValue("");
    expect(
      within(category)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["선택", "성장설계", "심화탐구", "빈 카테고리"]);
  });

  test("이름과 간단 설명 칸의 라벨과 안내 문구가 있다", async () => {
    await openForm();
    expect(input("패키지 상품명(필수)")).toHaveAttribute(
      "placeholder",
      "상품명을 작성해주세요",
    );
    expect(input("상품 간단 설명")).toHaveAttribute(
      "placeholder",
      "설명을 작성해주세요(10% 할인 등)",
    );
  });

  test("고객사 예시 이름이 그대로 들어간다", async () => {
    await openForm();
    const name = "부산캠퍼스 특별할인 학습관리 서비스(1개월이용권)";
    fireEvent.change(input("패키지 상품명(필수)"), {
      target: { value: name },
    });
    expect(input("패키지 상품명(필수)")).toHaveValue(name);
  });

  test("상태는 판매 중이 처음 값이고 추천배지는 ON과 OFF 중 하나를 고른다", async () => {
    await openForm();
    expect(input("상태 (판매 중이 기본)")).toHaveValue("selling");
    const badge = screen.getByRole("radiogroup", { name: "추천배지" });
    expect(
      within(badge)
        .getAllByRole("radio")
        .map((radio) => radio.textContent),
    ).toEqual(["ON", "OFF"]);
  });

  test("노출 기간은 시작 일자와 마감 일자를 달력으로 고른다", async () => {
    await openForm();
    const period = screen.getByRole("group", {
      name: "노출 기간 설정(달력)",
    });
    expect(within(period).getByLabelText("시작 일자")).toHaveAttribute(
      "type",
      "date",
    );
    expect(within(period).getByLabelText("마감 일자")).toHaveAttribute(
      "type",
      "date",
    );
  });

  test("정상가와 판매가격 칸만 있고 할인율, 유효기간, 횟수 설정 칸은 없다", async () => {
    await openForm();
    expect(input("정상가(원) (필수)")).toHaveAttribute("type", "number");
    expect(input("판매가격(원) (필수)")).toHaveAttribute("type", "number");
    expect(screen.queryByLabelText("할인율(%)")).toBeNull();
    expect(screen.queryByRole("group", { name: "유효기간 설정" })).toBeNull();
    expect(screen.queryByRole("group", { name: "횟수 설정" })).toBeNull();
  });

  test("아래에 뒤로가기와 등록 버튼이 있고 뒤로가기는 목록으로 간다", async () => {
    const { router } = await openForm();
    expect(screen.getByRole("button", { name: "등록" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "뒤로가기" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/admin/products"),
    );
  });

  test("상품구성(필수) 칸에 안내 문구와 +가 있고 누르면 칸 아래에 상품구성 선택이 펼쳐진다", async () => {
    await openForm();
    const box = components();
    expect(box).toHaveTextContent("패키지에 추가할 상품을 추가해주세요.");
    expect(box).toHaveTextContent("+");
    expect(box).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: "상품구성 선택" })).toBeNull();
    fireEvent.click(box);
    expect(box).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("group", { name: "상품구성 선택" }),
    ).toBeInTheDocument();
  });

  test("선택에는 숨김까지 등록된 단일 상품이 모두 체크박스 줄로 보이고 패키지는 없다", async () => {
    await openForm();
    fireEvent.click(components());
    expect(
      within(picker())
        .getAllByRole("checkbox")
        .map((box) => box.closest("label")?.textContent),
    ).toEqual(["성장설계 1개월", "성장설계 3개월", "심화탐구 단품"]);
  });

  test("상품을 여러 개 고르면 체크되고 칸에 상품명 칩으로 들어가며 체크를 풀면 빠진다", async () => {
    await openForm();
    fireEvent.click(components());
    pick("성장설계 1개월");
    pick("심화탐구 단품");
    expect(checkbox("성장설계 1개월")).toBeChecked();
    expect(checkbox("심화탐구 단품")).toBeChecked();
    expect(chips()).toEqual(["성장설계 1개월", "심화탐구 단품"]);
    expect(components()).not.toHaveTextContent(
      "패키지에 추가할 상품을 추가해주세요.",
    );
    pick("성장설계 1개월");
    expect(chips()).toEqual(["심화탐구 단품"]);
  });

  test("고른 구성마다 서비스와 이용기간(개월), 횟수, 개별 정가 칸이 비어 있고 입력한 값을 지닌다", async () => {
    await openForm();
    fireEvent.click(components());
    pick("성장설계 1개월");
    pick("심화탐구 단품");
    const row = component("심화탐구 단품");
    expect(row).toHaveTextContent("서비스: 심화탐구서비스");
    for (const label of ["이용기간(개월)", "횟수", "개별 정가(원) (필수)"]) {
      expect(within(row).getByLabelText(label)).toHaveValue(null);
    }
    type(row, "이용기간(개월)", "1");
    type(row, "횟수", "2");
    type(row, "개별 정가(원) (필수)", "5000");
    expect(within(row).getByLabelText("횟수")).toHaveValue(2);
    expect(
      within(component("성장설계 1개월")).getByLabelText("횟수"),
    ).toHaveValue(null);
  });

  test("같은 서비스는 한 번만 넣어 그 서비스의 다른 상품은 고를 수 없다", async () => {
    await openForm();
    fireEvent.click(components());
    pick("성장설계 1개월");
    expect(checkbox("성장설계 3개월")).toBeDisabled();
    expect(checkbox("성장설계 1개월")).toBeEnabled();
    expect(checkbox("심화탐구 단품")).toBeEnabled();
    pick("성장설계 1개월");
    expect(checkbox("성장설계 3개월")).toBeEnabled();
  });

  test("서비스가 정해지지 않은 상품은 목록에 보이지만 고를 수 없다", async () => {
    on(
      "GET",
      "admin/products",
      listBody({
        items: [productRow({ name: "서비스 없는 상품", program_key: null })],
      }),
    );
    await openForm();
    fireEvent.click(components());
    expect(checkbox("서비스 없는 상품")).toBeDisabled();
  });

  test("노출 범위는 처음에 전체 노출이고 커스텀하기를 켜면 소속 입력칸을 쓴다", async () => {
    await openForm();
    const scope = screen.getByRole("group", { name: "노출 범위" });
    expect(scope).toHaveTextContent("전체 노출");
    const custom = within(scope).getByRole("checkbox", { name: "커스텀하기" });
    expect(custom).not.toBeChecked();
    expect(screen.queryByRole("combobox", { name: "소속" })).toBeNull();
    fireEvent.click(custom);
    expect(
      await screen.findByRole("combobox", { name: "소속" }),
    ).toHaveAttribute(
      "placeholder",
      "등록된 소속 기업명이나 코드를 입력하세요",
    );
  });

  test("코드나 기관명에 든 글자로 소속을 찾고 첫 항목을 저절로 고르지 않으며 위아래 화살표와 Enter로 고른다", async () => {
    await openScope();
    search("HAN");
    await waitFor(() => expect(options()).toEqual(["HANA2026 | 하나은행"]));
    search("우리");
    await waitFor(() => expect(options()).toEqual(["WOORI2026 | 우리은행"]));
    expect(scopeInput()).not.toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(scopeInput(), { key: "ArrowDown" });
    fireEvent.keyDown(scopeInput(), { key: "Enter" });
    await waitFor(() =>
      expect(tenantChips()).toEqual(["WOORI2026 | 우리은행"]),
    );
  });

  test("소속은 하나라 다른 기관을 고르면 칩이 바뀌고 지우기로 비우며 Esc 로 닫고 없으면 안내한다", async () => {
    await openScope();
    search("HANA");
    fireEvent.click(await screen.findByRole("option", { name: /HANA2026/ }));
    search("WOOR");
    fireEvent.click(await screen.findByRole("option", { name: /WOORI2026/ }));
    await waitFor(() =>
      expect(tenantChips()).toEqual(["WOORI2026 | 우리은행"]),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "WOORI2026 | 우리은행 지우기" }),
    );
    await waitFor(() => expect(tenantChips()).toEqual([]));
    search("없는 소속");
    expect(await screen.findByText("일치하는 소속이 없습니다.")).toBeVisible();
    fireEvent.keyDown(scopeInput(), { key: "Escape" });
    await waitFor(() =>
      expect(scopeInput()).toHaveAttribute("aria-expanded", "false"),
    );
  });

  test("등록하면 고른 순서의 구성과 전체 노출, 추천배지 OFF 로 저장하고 목록으로 간다", async () => {
    on("POST", "admin/products/packages", productRow({ is_bundle: true }));
    const { router } = await openForm();
    fillPackage();
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/admin/products"),
    );
    expect(await screen.findByText("저장 완료")).toBeInTheDocument();
    expect(posted()).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        category_key: "growth",
        name: "부산캠퍼스 특별할인 학습관리 서비스(1개월이용권)",
        summary: "",
        list_price: 9900,
        price: 9900,
        tenant_id: null,
        display_starts_on: null,
        display_ends_on: null,
        status: "selling",
        is_recommended: false,
        components: [
          {
            product_id: "00000000-0000-4000-8000-000000000004",
            program_key: "inquiry",
            duration_months: 1,
            session_quota: 2,
            list_price: 5000,
          },
          {
            product_id: "00000000-0000-4000-8000-000000000001",
            program_key: "growth",
            duration_months: null,
            session_quota: 1,
            list_price: 0,
          },
        ],
      },
    ]);
  });

  test("구성마다 이용기간과 횟수 중 하나는 있어야 하고 개별 정가를 넣어야 등록한다", async () => {
    await openForm();
    fillPackage();
    const growth = component("성장설계 1개월");
    type(growth, "횟수", "");
    type(growth, "개별 정가(원) (필수)", "");
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    expect(growth).toHaveTextContent("이용기간이나 횟수를 넣어주세요.");
    expect(growth).toHaveTextContent("개별 정가를 작성해주세요.");
    expect(component("심화탐구 단품")).not.toHaveTextContent("넣어주세요.");
    expect(within(growth).getByLabelText("이용기간(개월)")).toHaveFocus();
    expect(posted()).toEqual([]);
  });

  test("필수 칸을 비우고 등록하면 칸마다 알리고 첫 칸으로 가며 저장하지 않는다", async () => {
    await openForm();
    fireEvent.click(screen.getByLabelText("커스텀하기"));
    change("시작 일자", "2026-12-01");
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    for (const message of [
      "카테고리를 선택해주세요",
      "상품명을 작성해주세요",
      "패키지에 추가할 상품을 추가해주세요.",
      "소속을 선택해주세요.",
      "마감 일자를 넣어주세요",
      "정상가를 작성해주세요.",
      "판매가격을 작성해주세요.",
    ]) {
      expect(screen.getByText(message, { selector: "p" })).toBeInTheDocument();
    }
    expect(input("카테고리(필수)")).toHaveFocus();
    expect(posted()).toEqual([]);
  });

  test("판매가격은 정상가보다 클 수 없고 최소 결제 금액보다 작을 수 없다", async () => {
    await openForm();
    fillPackage();
    change("판매가격(원) (필수)", "9901");
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    expect(
      screen.getByText("판매가격은 정상가보다 클 수 없어요."),
    ).toBeInTheDocument();
    expect(input("판매가격(원) (필수)")).toHaveFocus();
    change("판매가격(원) (필수)", "199");
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    expect(
      screen.getByText("판매가격은 200원보다 적을 수 없어요."),
    ).toBeInTheDocument();
    expect(posted()).toEqual([]);
  });

  test("입력 순서는 카테고리, 이름, 간단 설명, 상품구성, 노출 범위, 노출 기간, 상태, 추천배지, 버튼이다", async () => {
    await openForm();
    const ordered = [
      input("카테고리(필수)"),
      input("패키지 상품명(필수)"),
      input("상품 간단 설명"),
      components(),
      screen.getByRole("group", { name: "노출 범위" }),
      screen.getByRole("group", { name: "노출 기간 설정(달력)" }),
      input("상태 (판매 중이 기본)"),
      screen.getByRole("radiogroup", { name: "추천배지" }),
      screen.getByRole("button", { name: "등록" }),
    ];
    for (let i = 1; i < ordered.length; i++) {
      const previous = ordered[i - 1] as Element;
      expect(
        previous.compareDocumentPosition(ordered[i] as Element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  test("부산캠퍼스 소속 회원 전용으로 등록하면 그 소속 id 를 저장하고 커스텀하기를 끄면 전체 노출이다", async () => {
    on("POST", "admin/products/packages", productRow({ is_bundle: true }));
    await openScope();
    fillPackage();
    search("WOOR");
    fireEvent.click(await screen.findByRole("option", { name: /WOORI2026/ }));
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]).toHaveProperty(
      "tenant_id",
      "00000000-0000-4000-8000-0000000000a2",
    );
  });

  test("저장하는 동안 등록을 다시 누를 수 없고 실패 뒤 다시 보내면 같은 상품 id 다", async () => {
    let fail: (error: Error) => void = () => {};
    on(
      "POST",
      "admin/products/packages",
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    await openForm();
    fillPackage();
    const submit = () => screen.getByRole("button", { name: "등록" });
    fireEvent.click(submit());
    await waitFor(() => expect(submit()).toBeDisabled());
    fail(new Error("시간 초과"));
    await waitFor(() => expect(submit()).toBeEnabled());
    fireEvent.click(submit());
    await waitFor(() => expect(posted()).toHaveLength(2));
    const [first, second] = posted();
    expect(second).toEqual(first);
  });

  test("view 권한이면 입력이 잠기고 등록 버튼이 없다", async () => {
    renderProducts("/admin/products/new-package", false);
    await screen.findByRole("heading", { name: "패키지 상품" });
    expect(input("패키지 상품명(필수)")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "등록" })).toBeNull();
  });
});

const BUNDLE_ID = "00000000-0000-4000-8000-000000000003";
const BUNDLE_PATH = `/admin/products/${BUNDLE_ID}/edit`;
const BUNDLE_PATCH = `admin/products/packages/${BUNDLE_ID}`;

const savedComponent = (
  component_product_id: string | null,
  program_key: string,
) => ({
  component_product_id,
  program_key,
  duration_months: 1,
  session_quota: null,
  list_price: 5000,
});

// 저장된 패키지 한 건과 단일 상품들로 수정 화면을 연다.
async function openEdit(over: Parameters<typeof productRow>[0] = {}) {
  const saved = productRow({
    id: BUNDLE_ID,
    service_key: "inquiry",
    name: "부산캠퍼스 특별할인",
    badge: "10% 할인",
    list_price: 12000,
    price: 9900,
    is_active: true,
    is_orderable: false,
    is_recommended: true,
    display_starts_on: "2026-12-01",
    display_ends_on: "2026-12-31",
    tenant_id: tenants.items[0]?.id ?? null,
    program_key: null,
    is_bundle: true,
    components: [
      savedComponent("00000000-0000-4000-8000-000000000004", "inquiry"),
    ],
    ...over,
  });
  const { items } = listBody();
  on(
    "GET",
    "admin/products",
    listBody({ items: [...items.slice(0, 2), ...items.slice(3), saved] }),
  );
  on("GET", "admin/products/tenants", tenants);
  on("PATCH", BUNDLE_PATCH, saved);
  const view = renderProducts(BUNDLE_PATH);
  await screen.findByRole("heading", { name: "패키지 상품" });
  return view;
}

const patched = () =>
  callsTo("PATCH", BUNDLE_PATCH).map((call) => call.options.json);

describe("패키지 상품 수정 화면", () => {
  test("저장된 값을 채워 열고 카테고리는 바꾸지 못한다", async () => {
    await openEdit();
    expect(input("카테고리(필수)")).toHaveValue("inquiry");
    expect(input("카테고리(필수)")).toBeDisabled();
    expect(input("패키지 상품명(필수)")).toHaveValue("부산캠퍼스 특별할인");
    expect(input("상품 간단 설명")).toHaveValue("10% 할인");
    const inquiry = component("심화탐구 단품");
    expect(within(inquiry).getByLabelText("이용기간(개월)")).toHaveValue(1);
    expect(within(inquiry).getByLabelText("횟수")).toHaveValue(null);
    expect(within(inquiry).getByLabelText("개별 정가(원) (필수)")).toHaveValue(
      5000,
    );
    await waitFor(() => expect(tenantChips()).toEqual(["HANA2026 | 하나은행"]));
    expect(input("시작 일자")).toHaveValue("2026-12-01");
    expect(input("마감 일자")).toHaveValue("2026-12-31");
    expect(input("정상가(원) (필수)")).toHaveValue(12000);
    expect(input("판매가격(원) (필수)")).toHaveValue(9900);
    expect(input("상태 (판매 중이 기본)")).toHaveValue("payment_closed");
    expect(screen.getByRole("radio", { name: "ON" })).toBeChecked();
  });

  test("구성 상품이 정해지지 않은 옛 구성은 같은 서비스의 상품을 골라 값을 둔 채 잇는다", async () => {
    await openEdit({
      tenant_id: null,
      components: [savedComponent(null, "inquiry")],
    });
    fireEvent.click(components());
    expect(checkbox("심화탐구 단품")).toBeEnabled();
    pick("심화탐구 단품");
    expect(checkbox("심화탐구 단품")).toBeChecked();
    expect(chips()).toEqual(["심화탐구 단품"]);
    expect(
      within(component("심화탐구 단품")).getByLabelText("개별 정가(원) (필수)"),
    ).toHaveValue(5000);
  });

  test("고친 값을 PATCH 로 저장하고 목록으로 간다", async () => {
    const { router } = await openEdit();
    change("판매가격(원) (필수)", "11000");
    type(component("심화탐구 단품"), "횟수", "3");
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/admin/products"),
    );
    expect(patched()).toEqual([
      {
        name: "부산캠퍼스 특별할인",
        summary: "10% 할인",
        list_price: 12000,
        price: 11000,
        tenant_id: tenants.items[0]?.id,
        display_starts_on: "2026-12-01",
        display_ends_on: "2026-12-31",
        status: "payment_closed",
        is_recommended: true,
        components: [
          {
            product_id: "00000000-0000-4000-8000-000000000004",
            program_key: "inquiry",
            duration_months: 1,
            session_quota: 3,
            list_price: 5000,
          },
        ],
      },
    ]);
    expect(posted()).toEqual([]);
  });
});
