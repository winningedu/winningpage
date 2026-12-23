import { describe, expect, test } from "vitest";
import { pageParam, parsePage } from "#shared/common/pagination.js";

const BAD = ["0", "1.5", "3abc", "-1", "", "01", "12345678"];

describe("parsePage", () => {
  test("1 이상의 정수만 쪽 번호로 읽고 나머지는 1", () => {
    expect(parsePage("7")).toBe(7);
    expect(parsePage("9999999")).toBe(9_999_999);
    expect(parsePage(null)).toBe(1);
    for (const raw of BAD) expect(parsePage(raw), raw).toBe(1);
  });
});

describe("pageParam", () => {
  test("없으면 1, 형식이 틀리면 검증 실패", () => {
    expect(pageParam.parse(undefined)).toBe(1);
    expect(pageParam.parse("7")).toBe(7);
    for (const raw of BAD)
      expect(pageParam.safeParse(raw).success, raw).toBe(false);
  });
});
