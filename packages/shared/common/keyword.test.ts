import { describe, expect, test } from "vitest";
import { cutKeyword, keywordParam } from "#shared/common/keyword.js";

describe("cutKeyword", () => {
  test("25자까지는 앞뒤 공백까지 그대로 둔다", () => {
    const keyword = ` ${"가".repeat(23)} `;
    expect(cutKeyword(keyword)).toBe(keyword);
  });
  test("26자는 앞 25자만 남긴다", () => {
    expect(cutKeyword("가".repeat(26))).toBe("가".repeat(25));
  });
  test("NFD 로 들어온 한글은 NFC 로 맞춘 뒤 센다", () => {
    expect(cutKeyword("한".repeat(26).normalize("NFD"))).toBe("한".repeat(25));
  });
  test("이모지를 반으로 가르지 않는다", () => {
    expect(cutKeyword(`${"가".repeat(24)}😀나`)).toBe(`${"가".repeat(24)}😀`);
  });
});

describe("keywordParam", () => {
  test("긴 검색어를 거절하지 않고 자르며, 없어도 된다", () => {
    expect(keywordParam.parse("가".repeat(26))).toBe("가".repeat(25));
    expect(keywordParam.parse(undefined)).toBeUndefined();
  });
});
