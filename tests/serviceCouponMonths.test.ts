import { readFileSync } from "node:fs";
import { addMonthsIn } from "@winning/core/time/day.js";
import { describe, expect, it } from "vitest";

// DB 시험과 같은 표를 읽는다. 서비스 제공 쿠폰의 만료(fn_add_months)와 서비스이용횟수조정의 만료(addMonthsIn)가 갈리지 않는다.
const spec = readFileSync(
  new URL("../scripts/coupon-service.spec.sql", import.meta.url),
  "utf8",
);
const block = spec.slice(
  spec.indexOf("-- ADD_MONTHS_CASES_BEGIN"),
  spec.indexOf("-- ADD_MONTHS_CASES_END"),
);
const cases = [
  ...block.matchAll(/\('([^']+)'[^,]*, (\d+), '([^']+)', '([^']+)'/g),
].map(([, instant = "", months, tz = "", expected = ""]) => ({
  instant,
  months: Number(months),
  tz,
  expected: new Date(expected).toISOString(),
}));

describe("서비스 제공 쿠폰 이용권 만료", () => {
  it("DB 시험의 표를 모두 읽는다 (CPN-02#4.23)", () => {
    expect(cases).toHaveLength(4);
  });

  it.each(cases)(
    "$instant 에서 $months 개월($tz)은 addMonthsIn 과 같다 (CPN-02#4.23)",
    ({ instant, months, tz, expected }) => {
      expect(addMonthsIn(instant, months, tz)).toBe(expected);
    },
  );
});
