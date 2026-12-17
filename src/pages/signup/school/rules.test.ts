import { describe, expect, it } from "vitest";
import { isValidClassNumber } from "@/pages/signup/school/rules";

describe("isValidClassNumber", () => {
  it("1에서 99까지 정수 문자열을 받는다", () => {
    expect(isValidClassNumber("1")).toBe(true);
    expect(isValidClassNumber("99")).toBe(true);
  });

  it("0, 100, 숫자가 아닌 값은 거절한다", () => {
    expect(isValidClassNumber("0")).toBe(false);
    expect(isValidClassNumber("100")).toBe(false);
    expect(isValidClassNumber("1a")).toBe(false);
    expect(isValidClassNumber("")).toBe(false);
  });
});
