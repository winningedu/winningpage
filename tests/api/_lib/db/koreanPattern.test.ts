import { koreanPattern } from "@winning/api/_lib/db/koreanPattern.js";
import { describe, expect, test } from "vitest";
import { matchesKeyword } from "@/pages/admin/shared/matchesKeyword";

// apps/web/src/pages/admin/shared/matchesKeyword.test.ts 의 사례. 앞은 값, 뒤는 검색어들이다.
const CASES: [string, boolean, string[]][] = [
  ["김태운", true, ["김태운", "  태운 ", "", "   ", "ㄱㅌㅇ", "ㅌㅇ"]],
  ["김태운", false, ["이운영", "ㄱㅌㅂ", "kim", "123", "ㄱ1", "ㅁㅌ"]],
  ["김태운", true, ["김ㅌ", "ㄱ태운", "김ㅌㅇ"]],
  ["김태운", true, ["ㄱ", "기", "김", "김태", "김탱", "김태우"]],
  ["이강현", true, ["익ㅎ"]],
  ["Kim@Example.com", true, ["kim@EXAMPLE"]],
  ["김수현", true, ["ㄳㅎ"]],
  ["꿈나무학원", true, ["ㄲ"]],
  ["꿈나무학원", false, ["ㄱ"]],
  ["서울2고등학교", true, ["ㅅㅇㄱㄷ"]],
  ["김A태", true, ["ㄱㅌ"]],
  ["꿈나무", false, ["ㄱ"]],
];

const matches = (text: string, keyword: string) =>
  new RegExp(koreanPattern(keyword), "i").test(text);

describe("koreanPattern", () => {
  test("matchesKeyword 와 같은 답을 낸다", () => {
    for (const [text, expected, keywords] of CASES)
      for (const keyword of keywords) {
        const label = `${text} / ${keyword}`;
        expect(matches(text, keyword), label).toBe(expected);
        expect(matchesKeyword(text, keyword), label).toBe(expected);
      }
  });

  test("정규식 예약 문자는 글자 그대로 찾는다", () => {
    for (const char of ".*+?()[]{}|^$\\") {
      expect(matches(`가${char}나`, char), char).toBe(true);
      expect(matches("가나", char), char).toBe(false);
    }
  });
});
