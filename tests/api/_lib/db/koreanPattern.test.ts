import {
  keywordOr,
  koreanPattern,
} from "@winning/api/_lib/db/koreanPattern.js";
import { maskPhone } from "@winning/core/privacy/mask.js";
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

describe("keywordOr", () => {
  const columns = { text: ["title"], phone: "phone" } as const;
  const stored = ["010-1234-5678", "+82 10 1234 5678", "123-5678", "555678"];
  const phoneHits = (keyword: string) => {
    const quoted = keywordOr(keyword, columns)?.split('phone.match."')[1];
    if (!quoted) return [];
    const pattern = quoted.slice(0, -1).replace(/\\(.)/g, "$1");
    return stored.filter((value) => new RegExp(pattern).test(value));
  };

  test("빈 검색어는 조건을 걸지 않는다", () => {
    expect(keywordOr("", columns)).toBeNull();
    expect(keywordOr("   ", columns)).toBeNull();
  });

  test("쉼표, 괄호, 큰따옴표, 역슬래시를 값 안에 가둔다", () => {
    expect(keywordOr('a,(b)"\\', { text: ["title", "source"] })).toBe(
      String.raw`title.imatch."a,\\(b\\)\"\\\\",source.imatch."a,\\(b\\)\"\\\\"`,
    );
  });

  test("전화는 뒤 4자리만, 7자리 이상 번호에서 찾는다", () => {
    expect(phoneHits(" 5678 ")).toEqual(stored.slice(0, 3));
    expect(phoneHits("1234")).toEqual([]);
    expect(phoneHits("01012345678")).toEqual([]);
    expect(phoneHits("678")).toEqual([]);
  });

  test("maskPhone 이 끝 네 숫자를 보여 주는 번호만 그 숫자로 찾는다", () => {
    const values = [
      "555678",
      "5555678",
      "55-56-78",
      "123-5678",
      "010-1234-5678",
      "+82 10 1234 5678",
    ];
    for (const value of values) {
      const tail = value.replace(/[^0-9]/g, "").slice(-4);
      const quoted = keywordOr(tail, columns)?.split('phone.match."')[1] ?? "";
      const pattern = quoted.slice(0, -1).replace(/\\(.)/g, "$1");
      expect(new RegExp(pattern).test(value), value).toBe(
        maskPhone(value).endsWith(tail),
      );
    }
  });

  test("25자를 6열에 걸어도 요청 URL 이 16 KB 를 넘지 않는다", () => {
    const text = [
      "grade",
      "subject",
      "career_field",
      "title",
      "keywords",
      "source",
    ] as const;
    for (const sample of ["강남동작성북", "ㄱㄴㄷㅅㅇㅈ"]) {
      const url = new URL(
        "https://xxxxxxxxxxxxxxxxxxxx.supabase.co/rest/v1/winning_suhaeng_resource_db",
      );
      url.searchParams.set("select", `id,${text.join(",")},created_at`);
      const keyword = sample.repeat(5).slice(0, 25);
      url.searchParams.set("or", `(${keywordOr(keyword, { text })})`);
      url.searchParams.set("order", "created_at.desc,id.desc");
      url.searchParams.set("offset", "0");
      url.searchParams.set("limit", "20");
      expect(url.href.length, sample).toBeLessThan(16_384);
    }
  });

  const sixColumns = {
    text: ["grade", "subject", "career_field", "title", "keywords", "source"],
  } as const;
  const uncut = (keyword: string) => {
    const quoted = koreanPattern(keyword).replace(/[\\"]/g, "\\$&");
    return sixColumns.text
      .map((column) => `${column}.imatch."${quoted}"`)
      .join(",");
  };
  const encodedLength = (keyword: string) =>
    encodeURIComponent(keywordOr(keyword, sixColumns) ?? "").length;

  test.each(["ㄳ".repeat(25), "값닭삶앉읽".repeat(5)])(
    "%s 는 인코딩 길이 20,000 이하가 되게 뒤 글자부터 줄인다",
    (keyword) => {
      expect(encodedLength(keyword)).toBeLessThanOrEqual(20_000);
      const result = keywordOr(keyword, sixColumns);
      const prefixes = [...keyword].map((_, i) => keyword.slice(0, i + 1));
      const fitting = prefixes.filter(
        (prefix) => keywordOr(prefix, sixColumns) === result,
      );
      expect(fitting.length).toBeGreaterThan(0);
      const full = uncut(keyword.slice(0, (fitting[0] ?? "").length + 1));
      expect(encodeURIComponent(full).length).toBeGreaterThan(20_000);
    },
  );

  test.each(["ㄱㄴㄷㅅㅇㅈ", "강남동작성북", "abcxyz"])(
    "평범한 25자 %s 는 줄이지 않는다",
    (sample) => {
      const keyword = sample.repeat(5).slice(0, 25);
      expect(keywordOr(keyword, sixColumns)).toBe(uncut(keyword));
    },
  );
});
