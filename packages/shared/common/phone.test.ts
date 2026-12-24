import { describe, expect, test } from "vitest";
import {
  CARRIER_MOBILE_PATTERN,
  MOBILE_PATTERN,
} from "#shared/common/phone.js";

describe("휴대폰 번호 형식", () => {
  test("MOBILE_PATTERN 은 01 뒤의 모든 숫자를 받는다", () => {
    expect(MOBILE_PATTERN.test("01012345678")).toBe(true);
    expect(MOBILE_PATTERN.test("0121234567")).toBe(true);
    expect(MOBILE_PATTERN.test("010-1234-5678")).toBe(false);
    expect(MOBILE_PATTERN.test("0212345678")).toBe(false);
  });
  test("CARRIER_MOBILE_PATTERN 은 통신사 식별번호만 받는다", () => {
    expect(CARRIER_MOBILE_PATTERN.test("01012345678")).toBe(true);
    expect(CARRIER_MOBILE_PATTERN.test("0191234567")).toBe(true);
    expect(CARRIER_MOBILE_PATTERN.test("0121234567")).toBe(false);
    expect(CARRIER_MOBILE_PATTERN.test("010123456789")).toBe(false);
  });
});
