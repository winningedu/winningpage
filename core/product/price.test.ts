import { describe, expect, test } from "vitest";
import { salePrice } from "#core/product/price.js";

describe("salePrice", () => {
  test.each([
    [75_000, 10, 67_500],
    [29_995, 10, 26_995],
  ])(
    "정상가 %i원, 할인율 %i%% 는 원 단위 미만을 내린 %i원이다",
    (list, rate, price) => {
      expect(salePrice(list, rate)).toBe(price);
    },
  );

  test("할인이 없으면 정상가와 같다", () => {
    expect(salePrice(18_000, null)).toBe(18_000);
  });
});
