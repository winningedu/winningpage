// 쿠폰 목록 혜택 줄(CPN-01#6): 할인 크기, 최소 주문 금액, 최대 할인 금액 순서이고 최대 할인 금액은 넣었을 때만 보인다.

import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { expect, test } from "vitest";
import {
  benefitText,
  dateTimeText,
  discountSizeText,
} from "@/pages/admin/coupons/copy";

const AMOUNT = {
  discount_type: "amount" as const,
  discount_amount: 3000,
  discount_rate: null,
  max_discount_amount: null,
  min_amount: 40000,
};
const RATE = {
  discount_type: "rate" as const,
  discount_amount: null,
  discount_rate: 10,
  max_discount_amount: 15000,
  min_amount: 30000,
};

test("금액 할인은 할인 금액과 최소 주문 금액을 보인다", () => {
  expect(benefitText(AMOUNT)).toBe("3,000원 할인 (40,000원 이상 구매시)");
});

test("비율 할인은 할인 비율, 최소 주문 금액, 최대 할인 금액 순서로 보인다", () => {
  expect(benefitText(RATE)).toBe(
    "10% 할인 (30,000원 이상 구매시 / 최대 15,000원)",
  );
});

test("최대 할인 금액을 넣지 않은 비율 할인은 최대 할인 금액을 보이지 않는다", () => {
  expect(benefitText({ ...RATE, max_discount_amount: null })).toBe(
    "10% 할인 (30,000원 이상 구매시)",
  );
});

test("할인 크기는 비율이면 %, 금액이면 원으로 보인다", () => {
  expect(discountSizeText(RATE)).toBe("10%");
  expect(discountSizeText(AMOUNT)).toBe("3,000원");
});

test("시각은 점 표기이고 값이 없으면 - 다", () => {
  expect(dateTimeText("2026-08-02T01:00:00Z")).toBe(
    formatDateTimeDotted("2026-08-02T01:00:00Z"),
  );
  expect(dateTimeText(null)).toBe("-");
});
