// 매출 표의 결제수단과 승인번호 표기(REV-01#14).

import { expect, test } from "vitest";
import {
  approvalLabel,
  paymentMethodLabel,
} from "@/pages/admin/revenue/paymentDisplay";

const base = {
  method: null,
  card_issuer_code: null,
  approve_no: null,
  easy_pay_provider: null,
};

test("카드 결제는 카드사 이름과 PG 승인번호를 보인다", () => {
  const row = {
    ...base,
    method: "카드",
    card_issuer_code: "41",
    approve_no: "12345678",
  };
  expect(paymentMethodLabel(row)).toBe("신한카드");
  expect(approvalLabel(row)).toBe("12345678");
});

test("국민카드 코드는 KB국민카드로 보인다", () => {
  expect(
    paymentMethodLabel({ ...base, method: "카드", card_issuer_code: "11" }),
  ).toBe("KB국민카드");
});

test("모르는 카드사 코드는 카드사 이름 없이 카드로 보인다", () => {
  expect(
    paymentMethodLabel({ ...base, method: "카드", card_issuer_code: "ZZ" }),
  ).toBe("카드");
});

test("계좌이체는 승인번호 자리에 - 를 보인다", () => {
  const row = { ...base, method: "계좌이체", approve_no: "999" };
  expect(paymentMethodLabel(row)).toBe("계좌이체");
  expect(approvalLabel(row)).toBe("-");
});

test("간편결제는 제공사 이름을 결제수단으로 보인다", () => {
  const row = {
    ...base,
    method: "간편결제",
    easy_pay_provider: "카카오페이",
    approve_no: "KKO20287568",
  };
  expect(paymentMethodLabel(row)).toBe("카카오페이");
  expect(approvalLabel(row)).toBe("KKO20287568");
});

test("승인번호가 없으면 - 를 보인다", () => {
  expect(approvalLabel({ ...base, method: "카드" })).toBe("-");
  expect(paymentMethodLabel(base)).toBe("-");
});
