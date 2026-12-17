import { describe, expect, test } from "vitest";
import {
  buildSearchRows,
  searchSurveyNames,
} from "#api/_lib/growth/surveySearch.js";

describe("searchSurveyNames", () => {
  test("괄호, 쉼표, 별표, 따옴표가 든 학과명은 글자 그대로 찾는다", async () => {
    const patterns: string[] = [];
    const chain = {
      select: () => chain,
      ilike: (_column: string, pattern: string) => {
        patterns.push(pattern);
        return chain;
      },
      order: () => chain,
      limit: async () => ({ data: [], error: null }),
    };
    const db = { from: () => chain } as unknown as Parameters<
      typeof searchSurveyNames
    >[0];
    await searchSurveyNames(db, "department", '융합학부(AI),*"');
    expect(patterns).toEqual(['%융합학부(AI),*"%']);
  });
});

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
