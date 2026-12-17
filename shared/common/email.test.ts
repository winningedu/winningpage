import { describe, expect, test } from "vitest";
import { EMAIL_PATTERN, isValidEmail } from "#shared/common/email.js";

describe("isValidEmail", () => {
  test("골뱅이 앞뒤와 점이 있으면 참이다", () => {
    expect(isValidEmail("user@example.com")).toBe(true);
    expect(isValidEmail("홍길동@example.co.kr")).toBe(true);
    expect(EMAIL_PATTERN.test("a@b.c")).toBe(true);
  });
  test("형식이 틀리면 거짓이다", () => {
    for (const value of [
      "",
      "user",
      "user@",
      "@example.com",
      "user@example",
      "a b@c.d",
      "a@@b.c",
    ]) {
      expect(isValidEmail(value)).toBe(false);
    }
  });
});
