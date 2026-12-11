// 상품등록 진입과 단일 상품 등록 화면(PRD-01#6, PRD-02).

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
    const bundle = screen.getByRole("link", { name: "패키지 상품" });
    expect(bundle).toHaveAttribute("href", "/admin/products/new-package");
    expect(bundle).toHaveAttribute("target", "_blank");
  });

  test("view 권한이면 상품등록 버튼이 없다", async () => {
    renderProducts("/admin/products", false);
    await screen.findByText("성장설계 1개월");
    expect(screen.queryByRole("button", { name: "상품등록" })).toBeNull();
  });
});

async function openForm() {
  const view = renderProducts("/admin/products/new");
  await screen.findByRole("heading", { name: "단일 상품" });
  return view;
}

const input = (label: string) => screen.getByLabelText(label);
const fill = (label: string, value: string) =>
  fireEvent.change(input(label), { target: { value } });
const register = () =>
  fireEvent.click(screen.getByRole("button", { name: "등록" }));
const sentBodies = () =>
  callsTo("POST", "admin/products").map((call) => call.options.json);

function fillRequired() {
  fill("카테고리(필수)", "growth");
  fill("상품명(필수)", "[이용권] 위닝 학습진단");
  choose("월 입력");
  fill("유효기간 숫자", "1");
  fill("정상가(원) (필수)", "18000");
}

const radio = (name: string) => screen.getByRole("radio", { name });
const choose = (name: string) => fireEvent.click(radio(name));

describe("단일 상품 등록 화면", () => {
  test("카테고리 선택지는 만들어 둔 카테고리이고 칸마다 라벨과 안내 문구가 있다", async () => {
    await openForm();

    const category = input("카테고리(필수)") as HTMLSelectElement;
    expect([...category.options].slice(1).map((o) => o.textContent)).toEqual([
      "성장설계",
      "심화탐구",
      "빈 카테고리",
    ]);
    expect(input("상품명(필수)")).toHaveAttribute(
      "placeholder",
      "상품명을 작성해주세요",
    );
    expect(input("상품 간단 설명")).toHaveAttribute(
      "placeholder",
      "설명을 작성해주세요(10% 할인 등)",
    );
    expect(input("정상가(원) (필수)")).toHaveAttribute(
      "placeholder",
      "정상가를 작성해주세요.",
    );
  });

  test("등록하면 입력한 값을 보내고 목록으로 돌아간다", async () => {
    on("POST", "admin/products", productRow());
    const { router } = await openForm();
    fillRequired();
    fill("상품 간단 설명", "회원가입 시 1회 무료");

    register();

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/admin/products"),
    );
    expect(sentBodies()).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        category_key: "growth",
        name: "[이용권] 위닝 학습진단",
        summary: "회원가입 시 1회 무료",
        list_price: 18000,
        discount_rate: null,
        status: "selling",
        is_recommended: false,
        display_starts_on: null,
        display_ends_on: null,
        tenant_id: null,
        validity: { unit: "month", value: 1 },
        session_quota: null,
        base_monthly_price: null,
      },
    ]);
  });

  test("필수값이 비면 보내지 않고 빈 칸마다 글로 알린다", async () => {
    await openForm();

    register();

    expect(input("카테고리(필수)")).toHaveAccessibleDescription(
      "카테고리를 선택해주세요",
    );
    expect(input("상품명(필수)")).toHaveAccessibleDescription(
      "상품명을 작성해주세요",
    );
    expect(input("유효기간 숫자")).toBeInvalid();
    expect(input("정상가(원) (필수)")).toHaveAccessibleDescription(
      "정상가를 작성해주세요.",
    );
    expect(input("상품명(필수)")).toBeInvalid();
    expect(input("카테고리(필수)")).toHaveFocus();
    expect(sentBodies()).toEqual([]);
  });

  test("공백뿐인 상품명과 원 단위가 아닌 정상가도 막는다", async () => {
    await openForm();
    fill("카테고리(필수)", "growth");
    fill("상품명(필수)", "   ");
    fill("정상가(원) (필수)", "10.5");

    register();

    expect(input("상품명(필수)")).toBeInvalid();
    expect(input("정상가(원) (필수)")).toBeInvalid();
    expect(input("카테고리(필수)")).toBeValid();
    expect(sentBodies()).toEqual([]);
  });
  test("상태는 세 값 드롭다운이고 처음 값은 판매 중이며 고른 값을 보낸다", async () => {
    on("POST", "admin/products", productRow());
    await openForm();
    const status = input("상태 (판매 중이 기본)") as HTMLSelectElement;
    expect([...status.options].map((o) => o.textContent)).toEqual([
      "판매 중",
      "제공 예정",
      "숨김",
    ]);
    expect(status).toHaveDisplayValue("판매 중");

    fillRequired();
    fill("상태 (판매 중이 기본)", "payment_closed");
    register();

    await waitFor(() => expect(sentBodies()).toHaveLength(1));
    expect(sentBodies()[0]).toMatchObject({ status: "payment_closed" });
  });
  test("추천배지는 아무것도 골라져 있지 않고 ON 을 고르면 켠 값을 보낸다", async () => {
    on("POST", "admin/products", productRow());
    await openForm();
    const group = screen.getByRole("radiogroup", { name: "추천배지" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["ON", "OFF"]);
    for (const radio of radios) expect(radio).not.toBeChecked();

    fillRequired();
    fireEvent.click(within(group).getByRole("radio", { name: "ON" }));
    register();

    await waitFor(() => expect(sentBodies()).toHaveLength(1));
    expect(sentBodies()[0]).toMatchObject({ is_recommended: true });
  });
  test("PRD-02#1.3 칸 순서는 카테고리, 상품명, 상품 간단 설명, 노출 범위, 노출 기간, 유효기간, 횟수, 정상가, 할인율, 판매가격, 상태, 추천배지, 버튼이다", async () => {
    await openForm();
    const group = (name: string) => screen.getByRole("group", { name });
    const inOrder = [
      input("카테고리(필수)"),
      input("상품명(필수)"),
      input("상품 간단 설명"),
      group("노출 범위"),
      group("노출 기간 설정(달력)"),
      group("유효기간 설정"),
      group("횟수 설정"),
      input("정상가(원) (필수)"),
      input("할인율(%)"),
      input("판매가격 (자동 필수입력되도록)"),
      input("상태 (판매 중이 기본)"),
      screen.getByRole("radiogroup", { name: "추천배지" }),
      screen.getByRole("button", { name: "등록" }),
    ];
    for (const [index, element] of inOrder.slice(1).entries()) {
      const before = inOrder[index] as HTMLElement;
      expect(
        before.compareDocumentPosition(element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  test("노출 범위는 전체 노출로 보인다", async () => {
    await openForm();
    expect(screen.getByRole("group", { name: "노출 범위" })).toHaveTextContent(
      "전체 노출",
    );
  });

  test("달력으로 고른 시작 일자와 마감 일자를 보낸다", async () => {
    on("POST", "admin/products", productRow());
    await openForm();
    expect(
      screen.getByRole("group", { name: "노출 기간 설정(달력)" }),
    ).toContainElement(input("시작 일자"));
    expect(input("시작 일자")).toHaveAttribute("type", "date");
    expect(input("마감 일자")).toHaveAttribute("type", "date");

    fillRequired();
    fill("시작 일자", "2026-12-01");
    fill("마감 일자", "2026-12-31");
    register();

    await waitFor(() => expect(sentBodies()).toHaveLength(1));
    expect(sentBodies()[0]).toMatchObject({
      display_starts_on: "2026-12-01",
      display_ends_on: "2026-12-31",
    });
  });

  test.each([
    ["2026-12-01", "", "마감 일자", "마감 일자를 넣어주세요"],
    ["", "2026-12-31", "시작 일자", "시작 일자를 넣어주세요"],
    [
      "2026-12-31",
      "2026-12-01",
      "마감 일자",
      "마감 일자는 시작 일자와 같거나 뒤여야 해요",
    ],
  ])(
    "노출 기간이 %s 부터 %s 까지면 %s 칸을 짚고 보내지 않는다",
    async (startsOn, endsOn, label, message) => {
      await openForm();
      fillRequired();
      fill("시작 일자", startsOn);
      fill("마감 일자", endsOn);

      register();

      expect(input(label)).toHaveAccessibleDescription(message);
      expect(input(label)).toBeInvalid();
      expect(sentBodies()).toEqual([]);
    },
  );
  test("유효기간 설정은 일자 입력과 월 입력 라디오이고 처음은 일자 입력이다", async () => {
    await openForm();
    const group = screen.getByRole("group", { name: "유효기간 설정" });
    expect(group).toContainElement(radio("일자 입력"));
    expect(radio("일자 입력")).toBeChecked();
    expect(radio("월 입력")).not.toBeChecked();
    expect(input("유효기간 숫자")).toHaveAttribute("type", "number");
    expect(within(group).getByText("일")).toBeVisible();

    choose("월 입력");

    expect(within(group).getByText("월")).toBeVisible();
    expect(within(group).queryByText("일")).toBeNull();
  });

  test("횟수 설정은 설정 안 함이 처음 값이고 사용 가능 횟수 입력을 고르면 회 입력칸이 열린다", async () => {
    await openForm();
    const group = screen.getByRole("group", { name: "횟수 설정" });
    expect(radio("설정 안 함")).toBeChecked();
    expect(screen.queryByLabelText("사용 가능 횟수 숫자")).toBeNull();

    choose("사용 가능 횟수 입력");

    expect(group).toContainElement(input("사용 가능 횟수 숫자"));
    expect(within(group).getByText("회")).toBeVisible();
  });

  test("횟수 상품의 일자 입력은 30일로 고정이고 그 값을 보낸다", async () => {
    on("POST", "admin/products", productRow());
    await openForm();
    fill("카테고리(필수)", "growth");
    fill("상품명(필수)", "첨삭 5회");
    fill("정상가(원) (필수)", "18000");
    choose("사용 가능 횟수 입력");
    fill("사용 가능 횟수 숫자", "5");

    expect(input("유효기간 숫자")).toHaveValue(30);
    expect(input("유효기간 숫자")).toHaveAttribute("readonly");
    register();

    await waitFor(() => expect(sentBodies()).toHaveLength(1));
    expect(sentBodies()[0]).toMatchObject({
      validity: { unit: "day", value: 30 },
      session_quota: 5,
    });
  });

  test("월 입력과 횟수를 함께 넣으면 둘 다 보낸다", async () => {
    on("POST", "admin/products", productRow());
    await openForm();
    fillRequired();
    fill("유효기간 숫자", "3");
    choose("사용 가능 횟수 입력");
    fill("사용 가능 횟수 숫자", "12");
    register();

    await waitFor(() => expect(sentBodies()).toHaveLength(1));
    expect(sentBodies()[0]).toMatchObject({
      validity: { unit: "month", value: 3 },
      session_quota: 12,
    });
  });

  test("횟수 없이 일자 입력이면 월 입력을 쓰라고 알리고 보내지 않는다", async () => {
    await openForm();
    fillRequired();
    choose("일자 입력");
    fill("유효기간 숫자", "90");
    register();

    expect(input("유효기간 숫자")).toHaveAccessibleDescription(
      "일자 입력은 횟수 상품(구매일부터 30일)에만 써요. 기간제 상품은 월 입력으로 넣어주세요.",
    );
    expect(sentBodies()).toEqual([]);
  });

  test.each([
    ["월 값이 비면", "", "유효기간 숫자", "유효기간을 작성해주세요."],
    ["월 값이 0이면", "0", "유효기간 숫자", "유효기간을 작성해주세요."],
  ])("%s 알리고 보내지 않는다", async (_label, value, field, message) => {
    await openForm();
    fillRequired();
    fill(field, value);
    register();

    expect(input(field)).toHaveAccessibleDescription(message);
    expect(sentBodies()).toEqual([]);
  });

  test("횟수 입력을 골랐는데 비면 알리고 보내지 않는다", async () => {
    await openForm();
    fillRequired();
    choose("사용 가능 횟수 입력");
    register();

    expect(input("사용 가능 횟수 숫자")).toHaveAccessibleDescription(
      "사용 가능 횟수를 작성해주세요.",
    );
    expect(sentBodies()).toEqual([]);
  });

  const salePriceField = () => input("판매가격 (자동 필수입력되도록)");

  test("판매가격은 넣는 칸이 아니고 정상가와 할인율로 채워진다", async () => {
    await openForm();
    expect(input("할인율(%)")).toHaveAttribute(
      "placeholder",
      "할인율을 작성해주세요.",
    );
    expect(salePriceField()).toHaveAttribute("readonly");
    expect(salePriceField()).toHaveAttribute("placeholder", "자동입력");
    expect(salePriceField()).toHaveValue("");

    fill("정상가(원) (필수)", "29995");
    expect(salePriceField()).toHaveValue("29995");

    fill("할인율(%)", "10");
    expect(salePriceField()).toHaveValue("26995");
  });

  test("넣은 할인율을 보내고 판매가격은 보내지 않는다", async () => {
    on("POST", "admin/products", productRow());
    await openForm();
    fillRequired();
    fill("할인율(%)", "10");
    fill("기준 월 정가(원)", "18000");
    register();

    await waitFor(() => expect(sentBodies()).toHaveLength(1));
    expect(sentBodies()[0]).toMatchObject({
      discount_rate: 10,
      base_monthly_price: 18000,
    });
    expect(sentBodies()[0]).not.toHaveProperty("price");
  });

  const RATE_RANGE = "할인율은 1부터 99까지의 정수로 넣어주세요.";

  test.each([
    ["0", RATE_RANGE],
    ["100", RATE_RANGE],
    ["10.5", RATE_RANGE],
    ["99", "판매가격이 200원보다 적어지는 할인율은 저장할 수 없어요."],
  ])("할인율 %s 은 알리고 보내지 않는다", async (rate, message) => {
    await openForm();
    fillRequired();
    fill("할인율(%)", rate);
    register();

    expect(input("할인율(%)")).toHaveAccessibleDescription(message);
    expect(sentBodies()).toEqual([]);
  });

  test("기준 월 정가 칸은 월 입력에 할인율이 있을 때만 열린다", async () => {
    await openForm();
    const base = () => screen.queryByLabelText("기준 월 정가(원)");
    expect(base()).toBeNull();
    fill("할인율(%)", "10");
    expect(base()).toBeNull();

    choose("월 입력");

    expect(base()).toBeVisible();
    fill("할인율(%)", "");
    expect(base()).toBeNull();
  });

  test.each([
    ["비면", ""],
    ["0이면", "0"],
  ])(
    "장기이용 할인 상품의 기준 월 정가가 %s 알리고 보내지 않는다",
    async (_label, value) => {
      await openForm();
      fillRequired();
      fill("할인율(%)", "10");
      fill("기준 월 정가(원)", value);
      register();

      expect(input("기준 월 정가(원)")).toHaveAccessibleDescription(
        "기준 월 정가를 작성해주세요.",
      );
      expect(sentBodies()).toEqual([]);
    },
  );

  test("뒤로가기를 누르면 저장하지 않고 목록으로 돌아간다", async () => {
    const { router } = await openForm();

    fireEvent.click(screen.getByRole("button", { name: "뒤로가기" }));

    expect(router.state.location.pathname).toBe("/admin/products");
    expect(sentBodies()).toEqual([]);
  });

  test("view 권한이면 주소로 들어와도 등록 버튼이 없다", async () => {
    renderProducts("/admin/products/new", false);
    await screen.findByRole("heading", { name: "단일 상품" });

    expect(screen.queryByRole("button", { name: "등록" })).toBeNull();
    expect(screen.getByRole("button", { name: "뒤로가기" })).toBeEnabled();
  });
});

const TENANTS = {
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

// 단일 상품의 노출 범위에서 커스텀하기를 켠다.
async function openScope() {
  on("GET", "admin/products/tenants", TENANTS);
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

describe("단일 상품의 노출 범위", () => {
  // PRD-02#5.3
  test("커스텀하기로 고른 소속 하나를 그 상품의 전용 소속으로 보낸다", async () => {
    on("POST", "admin/products", productRow());
    await openScope();
    fillRequired();
    search("HANA");
    fireEvent.click(await screen.findByRole("option", { name: /HANA2026/ }));
    register();

    await waitFor(() => expect(sentBodies()).toHaveLength(1));
    expect(sentBodies()[0]).toMatchObject({
      tenant_id: TENANTS.items[0]?.id,
    });
  });

  test("커스텀하기를 켜고 소속을 고르지 않으면 보내지 않는다", async () => {
    await openScope();
    fillRequired();
    register();

    expect(scopeInput()).toHaveAccessibleDescription("소속을 선택해주세요.");
    expect(sentBodies()).toEqual([]);
  });
});

describe("단일 상품의 소속 고르기", () => {
  const options = () =>
    screen.queryAllByRole("option").map((option) => option.textContent);
  const chips = () =>
    Array.from(
      document.querySelectorAll("[data-tenant-chip]"),
      (chip) => chip.textContent,
    );

  // PRD-02#6.5
  test("고른 소속은 칩 하나이고 다른 소속을 고르면 바뀐 소속만 보낸다", async () => {
    on("POST", "admin/products", productRow());
    await openScope();
    fillRequired();
    search("HANA");
    fireEvent.click(await screen.findByRole("option", { name: /HANA2026/ }));
    search("WOOR");
    fireEvent.click(await screen.findByRole("option", { name: /WOORI2026/ }));
    await waitFor(() => expect(chips()).toEqual(["WOORI2026 | 우리은행"]));
    register();

    await waitFor(() => expect(sentBodies()).toHaveLength(1));
    expect(sentBodies()[0]).toMatchObject({
      tenant_id: TENANTS.items[1]?.id,
    });
  });

  // PRD-02#6.7
  test("친 글자가 코드나 기관명에 든 소속만 보이고 입력칸에 안내 문구가 있다", async () => {
    await openScope();
    expect(scopeInput()).toHaveAttribute(
      "placeholder",
      "등록된 소속 기업명이나 코드를 입력하세요",
    );
    search("WOORI20");
    await waitFor(() => expect(options()).toEqual(["WOORI2026 | 우리은행"]));
    search("하나");
    await waitFor(() => expect(options()).toEqual(["HANA2026 | 하나은행"]));
  });
});
