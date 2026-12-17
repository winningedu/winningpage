import { describe, expect, test } from "vitest";

import { escapeIlikeForOr, escapeIlikeValue } from "#api/_lib/ilike.js";

describe("escapeIlikeForOr", () => {
  const escapeTerm = escapeIlikeForOr;

  test("PostgREST 구문 문자와 와일드카드 별표를 지운다", () => {
    expect(escapeTerm('a,b(c)d*e"f')).toBe("abcdef");
  });

  test("or 필터에 조건을 덧붙이는 입력이 절을 늘리지 못한다", () => {
    const value = escapeTerm('x%,id.not.is.null),and(role.eq."admin"');
    expect(value).not.toMatch(/[,()*"]/);
    expect(value).toBe("x\\%id.not.is.nullandrole.eq.admin");
  });

  test("% 와 _ 를 이스케이프한다", () => {
    expect(escapeTerm("100%_a")).toBe("100\\%\\_a");
  });

  test("역슬래시는 지워서 이스케이프를 되돌리지 못한다", () => {
    expect(escapeTerm("a\\%b\\")).toBe("a\\%b");
  });

  test("빈 문자열과 지울 문자뿐인 입력은 빈 문자열이다", () => {
    expect(escapeTerm("")).toBe("");
    expect(escapeTerm(',()*"\\')).toBe("");
  });

  test("한글과 공백은 그대로 둔다", () => {
    expect(escapeTerm(" 서울 대학교 ")).toBe(" 서울 대학교 ");
  });
});

describe("escapeIlikeValue", () => {
  test("% _ 역슬래시만 이스케이프한다", () => {
    expect(escapeIlikeValue("a%b_c\\d")).toBe("a\\%b\\_c\\\\d");
  });

  test("괄호, 쉼표, 별표, 따옴표, 한글은 그대로 둔다", () => {
    expect(escapeIlikeValue('연세대학교(미래),*"')).toBe('연세대학교(미래),*"');
  });

  test("빈 문자열은 빈 문자열이다", () => {
    expect(escapeIlikeValue("")).toBe("");
  });
});
