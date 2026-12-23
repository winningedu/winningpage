import { describe, expect, test } from "vitest";
import { PASSWORD_PATTERN } from "#shared/common/password.js";

describe("PASSWORD_PATTERN", () => {
  test("영문, 숫자, 특수문자를 모두 넣고 6자 이상이면 통과한다", () => {
    expect(PASSWORD_PATTERN.test("abc12!")).toBe(true);
    expect(PASSWORD_PATTERN.test("Ab1!Ab1!Ab1!")).toBe(true);
  });
  test("하나라도 빠지거나 6자 미만이면 거절한다", () => {
    for (const value of [
      "",
      "ab1!a",
      "abcdef1",
      "abcdef!",
      "12345!",
      "abc123",
    ]) {
      expect(PASSWORD_PATTERN.test(value)).toBe(false);
    }
  });
});
