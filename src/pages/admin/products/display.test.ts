// 상품 목록 칸 표시 함수. 할인율 계산과 금액, 날짜 모양을 확인한다.

import { describe, expect, test } from "vitest";
import {
  discountRate,
  discountText,
  moneyText,
  registeredDateText,
  salePriceText,
  statusText,
} from "@/pages/admin/products/display";

describe("discountRate", () => {
  test("정상가에서 판매가를 뺀 비율을 반올림한 정수로 돌려준다", () => {
    expect(discountRate(10000, 9000)).toBe(10);
    expect(discountRate(10000, 6750)).toBe(33);
    expect(discountRate(3, 2)).toBe(33);
  });

  test("판매가가 정상가 이상이거나 정상가가 0이면 null 이다", () => {
    expect(discountRate(10000, 10000)).toBeNull();
    expect(discountRate(10000, 12000)).toBeNull();
    expect(discountRate(0, 0)).toBeNull();
  });
});

describe("칸 문구", () => {
  test("금액은 천 단위 쉼표와 원을 붙인다", () => {
    expect(moneyText(10000)).toBe("10,000원");
    expect(moneyText(0)).toBe("0원");
  });

  test("할인이 없으면 할인율과 판매가는 하이픈이다", () => {
    expect(discountText(10000, 10000)).toBe("-");
    expect(salePriceText(10000, 10000)).toBe("-");
  });

  test("할인이 있으면 할인율은 퍼센트, 판매가는 금액이다", () => {
    expect(discountText(10000, 9000)).toBe("10%");
    expect(salePriceText(75000, 67500)).toBe("67,500원");
  });

  test("상태는 판매 중, 제공 예정, 숨김 셋이다", () => {
    expect(statusText(true, true)).toBe("판매 중");
    // 이용신청 페이지에 보이지만 결제를 막는 값(PRD-02#13).
    expect(statusText(true, false)).toBe("제공 예정");
    expect(statusText(false, true)).toBe("숨김");
    expect(statusText(false, false)).toBe("숨김");
  });

  test("등록일자는 지정한 시간대의 날짜를 'YYYY. MM. DD' 로 보인다", () => {
    expect(registeredDateText("2026-09-14T12:00:00Z", "UTC")).toBe(
      "2026. 09. 14",
    );
    expect(registeredDateText("2026-09-14T23:30:00Z", "Asia/Seoul")).toBe(
      "2026. 09. 15",
    );
  });
});
