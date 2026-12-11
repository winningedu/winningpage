import { describe, expect, test } from "vitest";
import { buildSearchRows, escapeIlike } from "#api/_lib/growth/surveySearch.js";

describe("buildSearchRows", () => {
  test("중복과 빈 값을 걷고 등장 순서를 지킨다", () => {
    expect(
      buildSearchRows([
        { name: "도시공학과" },
        { name: " " },
        { name: null },
        { name: "도시공학과" },
        { name: "도시계획학과" },
      ]),
    ).toEqual(["도시공학과", "도시계획학과"]);
  });
});

describe("escapeIlike", () => {
  test("% _ \\ 를 이스케이프한다", () => {
    expect(escapeIlike("a%b_c\\d")).toBe("a\\%b\\_c\\\\d");
  });
});
