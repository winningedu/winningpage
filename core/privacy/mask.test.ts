import { describe, expect, test } from "vitest";
import { maskEmail, maskPhone } from "#core/privacy/mask.js";

describe("maskPhone (A3)", () => {
  test("앞 3자리와 뒤 4자리만 남긴다", () => {
    expect(maskPhone("010-1234-5678")).toBe("010-****-5678");
    expect(maskPhone("02-123-4567")).toBe("021-****-4567");
  });

  test("빈 값은 -, 7자리 미만은 *** 다", () => {
    expect(maskPhone("")).toBe("-");
    expect(maskPhone(null)).toBe("-");
    expect(maskPhone("12-34")).toBe("***");
  });
});

describe("maskEmail (A3)", () => {
  test("로컬 앞 2자만 남긴다", () => {
    expect(maskEmail("student@example.com")).toBe("st*****@example.com");
  });

  test("빈 값은 -, 모양이 틀리면 *** 다", () => {
    expect(maskEmail(undefined)).toBe("-");
    expect(maskEmail("no-at-sign")).toBe("***");
  });
});
