import { describe, expect, test } from "vitest";
import { formatAmount } from "@/pages/admin/shared/formatAmount";

// PRD-01#8, REV-01#13: 금액 열의 칸에는 "10,000"처럼 숫자만 보인다.
describe("formatAmount", () => {
  test("천 단위 쉼표만 붙이고 단위는 붙이지 않는다", () => {
    expect(formatAmount(10000)).toBe("10,000");
    expect(formatAmount(0)).toBe("0");
    expect(formatAmount(-67500)).toBe("-67,500");
  });

  test("소수는 반올림한다", () => {
    expect(formatAmount(1234.5)).toBe("1,235");
  });
});
