import { describe, expect, test } from "vitest";
import { isRecord } from "#shared/common/isRecord.js";

describe("isRecord", () => {
  test("객체면 참이다", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(new Date(0))).toBe(true);
  });
  test("null, 배열, 원시값은 거짓이다", () => {
    for (const value of [
      null,
      undefined,
      [],
      [1],
      "a",
      "",
      0,
      1,
      false,
      true,
    ]) {
      expect(isRecord(value)).toBe(false);
    }
    expect(isRecord(() => 1)).toBe(false);
  });
});
