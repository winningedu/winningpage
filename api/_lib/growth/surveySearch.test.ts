import { describe, expect, test } from "vitest";
import {
  buildSearchRows,
  searchSurveyNames,
} from "#api/_lib/growth/surveySearch.js";

describe("searchSurveyNames", () => {
  test("지울 문자뿐인 검색어는 DB 를 읽지 않고 빈 목록이다", async () => {
    const db = {
      from: () => {
        throw new Error("DB 를 읽으면 안 된다");
      },
    } as unknown as Parameters<typeof searchSurveyNames>[0];
    await expect(searchSurveyNames(db, "department", "()")).resolves.toEqual(
      [],
    );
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
