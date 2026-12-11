// 쿠폰 화면 보강 테스트(T4): 할인 칸의 단위와 자리 표시 값, 금액 0 차단, 총 발행 수량 표시, 선물 코드 생성.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import { on, resetApi } from "@/pages/admin/coupons/fakeApi";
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
