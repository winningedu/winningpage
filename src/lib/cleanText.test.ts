import { describe, expect, test } from "vitest";
import { cleanText } from "@/lib/cleanText";

describe("cleanText", () => {
  test("앞뒤 공백을 걷는다", () => {
    expect(cleanText("  한글 text  ")).toBe("한글 text");
  });
  test("falsy 값은 빈 문자열이고 그 밖은 문자열로 바꾼다", () => {
    for (const value of [null, undefined, "", 0, false]) {
      expect(cleanText(value)).toBe("");
    }
    expect(cleanText(12)).toBe("12");
  });
});
