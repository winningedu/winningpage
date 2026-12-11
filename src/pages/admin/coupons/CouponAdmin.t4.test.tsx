// 쿠폰 화면 보강 테스트(T4): 할인 칸의 단위와 자리 표시 값, 금액 0 차단, 총 발행 수량 표시, 선물 코드 생성.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import { callsTo, on, resetApi } from "@/pages/admin/coupons/fakeApi";
import { generateGiftCode } from "@/pages/admin/coupons/form";
import {
  couponRow,
  listBody,
  renderCoupons,
} from "@/pages/admin/coupons/testKit";

beforeEach(() => {
  resetApi();
  on("GET", "admin/coupons", listBody());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

const SCREENS = [
  {
    name: "지정 발행",
    path: "/admin/coupons/new/designated",
    heading: "지정 발행 쿠폰 정보",
  },
  {
    name: "자동발급",
    path: "/admin/coupons/new/auto",
    heading: "자동 발급 쿠폰 정보",
  },
] as const;

const draftRow = {
  ...couponRow,
  title: "회원가입 감사 쿠폰",
  discount_amount: 3000,
  min_amount: 40000,
  valid_until: "2026-12-31",
  is_active: false,
  is_draft: true,
  target_type: "all",
};

async function openDraftEdit() {
  on("GET", "admin/coupons/c1", draftRow);
  const view = renderCoupons("/admin/coupons/c1/designated");
  await screen.findByDisplayValue("회원가입 감사 쿠폰");
  return view;
}

function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByRole("spinbutton", { name: label }), {
    target: { value },
  });
}

function setName(value: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "쿠폰명(필수)" }), {
    target: { value },
  });
}

const AMOUNT_ERROR = "할인 금액은 1원 이상이어야 해요.";

function fieldRow(name: string) {
  const input = screen.getByRole("spinbutton", { name });
  return { input, row: within(input.parentElement as HTMLElement) };
}

for (const { name, path, heading } of SCREENS) {
  test(`CPN-02#5.1 CPN-03#4.2 ${name} 등록의 비율 할인 칸은 단위 % 와 자리 표시 값 0 이다`, async () => {
    renderCoupons(path);
    await screen.findByRole("heading", { name: heading });

    fireEvent.click(screen.getByRole("radio", { name: "비율 할인" }));

    const { input, row } = fieldRow("할인 비율");
    expect(input).toHaveAttribute("placeholder", "0");
    expect(row.getByText("%")).toBeVisible();
  });

  test(`CPN-02#5.2 CPN-03#4.3 ${name} 등록의 금액 할인 칸은 단위 원 과 자리 표시 값 0 이다`, async () => {
    renderCoupons(path);
    await screen.findByRole("heading", { name: heading });

    fireEvent.click(screen.getByRole("radio", { name: "금액 할인" }));

    const { input, row } = fieldRow("할인 금액");
    expect(input).toHaveAttribute("placeholder", "0");
    expect(row.getByText("원")).toBeVisible();
  });
}

test("CPN-04#4.1 수정 화면의 금액 할인 칸은 단위 원 과 자리 표시 값 0 이다", async () => {
  await openDraftEdit();

  const { input, row } = fieldRow("할인 금액");
  expect(input).toHaveAttribute("placeholder", "0");
  expect(row.getByText("원")).toBeVisible();
});

for (const { name, path, heading } of SCREENS) {
  test(`CPN-02#5.5 CPN-03#4.4 ${name} 등록은 할인 금액 0 을 막고 할인 금액 칸에 알린다`, async () => {
    renderCoupons(path);
    await screen.findByRole("heading", { name: heading });
    setName("영원 쿠폰");
    type("할인 금액", "0");

    press("등록");

    const { input } = fieldRow("할인 금액");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(AMOUNT_ERROR);
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  });
}

test("CPN-04#4.3 수정 화면의 등록도 할인 금액 0 을 막고 저장하지 않는다", async () => {
  await openDraftEdit();
  type("할인 금액", "0");

  press("등록");

  expect(fieldRow("할인 금액").input).toHaveAccessibleDescription(AMOUNT_ERROR);
  expect(callsTo("PATCH", "admin/coupons/c1")).toHaveLength(0);
});

test("CPN-04#3.4 최소 주문 금액 칸은 4만원 이상 3000원 할인과 10만원 이상 5000원 할인 값을 그대로 보낸다", async () => {
  on("POST", "admin/coupons", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  for (const [min, discount] of [
    ["40000", "3000"],
    ["100000", "5000"],
  ] as const) {
    resetApi();
    on("GET", "admin/coupons", listBody());
    on("POST", "admin/coupons", couponRow);
    const view = renderCoupons("/admin/coupons/new/designated");
    await screen.findByRole("heading", { name: "지정 발행 쿠폰 정보" });
    setName(`${min} 이상 쿠폰`);
    type("할인 금액", discount);
    type("최소 주문 금액", min);

    press("등록");

    await waitFor(() =>
      expect(callsTo("POST", "admin/coupons")).toHaveLength(1),
    );
    expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
      discount_type: "amount",
      discount_amount: Number(discount),
      min_amount: Number(min),
    });
    view.unmount();
  }
});

test("CPN-01#9.4 목록의 사용/발행 칸은 사용 횟수 뒤 슬래시 다음에 총 발행 수량을 보인다", async () => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [{ ...couponRow, grant_type: "auto", max_redemptions: 100 }],
      redemptionStats: {
        byCoupon: { c1: { active: 30, total: 35 } },
        truncated: false,
      },
    }),
  );
  renderCoupons();

  expect(await screen.findByText("30회/100")).toBeVisible();
});

test("CPN-05#2.2 선물 쿠폰 코드는 알파벳과 숫자를 섞어 무작위로 만든다", () => {
  const codes = Array.from({ length: 200 }, generateGiftCode);

  for (const code of codes)
    expect(code).toMatch(/^WIN-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  const body = codes.join("").replaceAll("WIN-", "").replaceAll("-", "");
  expect(body).toMatch(/[A-Z]/);
  expect(body).toMatch(/[0-9]/);
  expect(new Set(codes).size).toBeGreaterThan(190);
});

test("CPN-05#2.2 선물 쿠폰 코드 생성 버튼은 누를 때마다 새 무작위 코드를 코드 칸에 채우고 총 발행 수량을 1로 맞춘다", async () => {
  renderCoupons("/admin/coupons/new");
  await screen.findByText("쿠폰 키");
  const codeInput = screen.getByRole("textbox", { name: "고객 입력 코드" });
  expect(codeInput).toHaveValue("");

  press("선물 쿠폰 코드 생성");
  const first = (codeInput as HTMLInputElement).value;
  press("선물 쿠폰 코드 생성");
  const second = (codeInput as HTMLInputElement).value;

  expect(first).toMatch(/^WIN-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  expect(second).toMatch(/^WIN-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  expect(second).not.toBe(first);
  expect(screen.getByRole("textbox", { name: "총 발행 수량" })).toHaveValue(
    "1",
  );
});

test("무작위 코드 모양의 총 발행 수량 칸은 무제한 자리 표시를 보이지 않는다", async () => {
  renderCoupons("/admin/coupons/new/code");
  await screen.findByRole("heading", { level: 1, name: "코드 발행 쿠폰 정보" });

  fireEvent.click(screen.getByRole("radio", { name: "무작위 코드" }));

  expect(
    screen.getByRole("textbox", { name: "총 발행 수량" }),
  ).not.toHaveAttribute("placeholder", "무제한");
});

test.each(SCREENS)(
  "$name 쿠폰의 총 발행 수량 칸은 무제한 자리 표시를 보인다",
  async ({ path, heading }) => {
    renderCoupons(path);
    await screen.findByRole("heading", { level: 1, name: heading });

    expect(
      screen.getByRole("textbox", { name: "총 발행 수량" }),
    ).toHaveAttribute("placeholder", "무제한");
  },
);
