import { describe, expect, test } from "vitest";
import { matchesKeyword } from "@/pages/admin/shared/matchesKeyword";

describe("matchesKeyword", () => {
  test("완성한 글자로 찾는다", () => {
    expect(matchesKeyword("김태운", "김태운")).toBe(true);
    expect(matchesKeyword("김태운", "이운영")).toBe(false);
  });

  test("영문은 대소문자를 가리지 않고 앞뒤 공백과 빈 검색어를 받는다", () => {
    expect(matchesKeyword("Kim@Example.com", "kim@EXAMPLE")).toBe(true);
    expect(matchesKeyword("김태운", "  태운 ")).toBe(true);
    expect(matchesKeyword("김태운", "")).toBe(true);
    expect(matchesKeyword("김태운", "   ")).toBe(true);
  });

  test("초성으로 찾는다", () => {
    expect(matchesKeyword("김태운", "ㄱㅌㅇ")).toBe(true);
    expect(matchesKeyword("김태운", "ㅌㅇ")).toBe(true);
    expect(matchesKeyword("김태운", "ㄱㅌㅂ")).toBe(false);
  });

  test("윈도우 입력기가 합친 겹자음도 초성 둘로 찾는다", () => {
    expect(matchesKeyword("김수현", "ㄳㅎ")).toBe(true);
  });

  test("된소리 초성은 예사소리와 다른 글자다", () => {
    expect(matchesKeyword("꿈나무학원", "ㄲ")).toBe(true);
    expect(matchesKeyword("꿈나무학원", "ㄱ")).toBe(false);
  });

  test("영문이나 숫자 검색어는 초성으로 맞추지 않는다", () => {
    expect(matchesKeyword("김태운", "kim")).toBe(false);
    expect(matchesKeyword("김태운", "123")).toBe(false);
    expect(matchesKeyword("김태운", "ㄱ1")).toBe(false);
  });

  test("완성한 글자와 초성을 섞은 검색어로 찾는다", () => {
    expect(matchesKeyword("김태운", "김ㅌ")).toBe(true);
    expect(matchesKeyword("김태운", "ㄱ태운")).toBe(true);
    expect(matchesKeyword("김태운", "김ㅌㅇ")).toBe(true);
  });

  test("치는 도중의 모든 글자에서 찾는다", () => {
    for (const typed of [
      "ㄱ",
      "기",
      "김",
      "김ㅌ",
      "김태",
      "김탱",
      "김태우",
      "김태운",
    ])
      expect(matchesKeyword("김태운", typed), typed).toBe(true);
    expect(matchesKeyword("이강현", "익ㅎ")).toBe(true);
  });

  test("섞어 쳐도 음절 경계와 된소리를 지킨다", () => {
    expect(matchesKeyword("서울2고등학교", "ㅅㅇㄱㄷ")).toBe(true);
    expect(matchesKeyword("김A태", "ㄱㅌ")).toBe(true);
    expect(matchesKeyword("김태운", "ㅁㅌ")).toBe(false);
    expect(matchesKeyword("꿈나무", "ㄱ")).toBe(false);
  });
});
