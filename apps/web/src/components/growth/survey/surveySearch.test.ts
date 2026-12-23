import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", () => ({ api: { get: mocks.get } }));

interface Parse {
  parse: (value: unknown) => unknown;
}

const respond = (value: unknown) =>
  mocks.get.mockReturnValue({
    json: async (schema: Parse) => schema.parse(value),
  });

beforeEach(() => mocks.get.mockReset());

import {
  pushUniversity,
  searchDepartments,
  searchOutcome,
  searchUniversities,
  toggleOption,
} from "@/components/growth/survey/surveySearch";

describe("searchOutcome", () => {
  test("검색어가 비어 있으면 idle", () => {
    expect(searchOutcome({ query: "  ", loading: false, results: [] })).toBe(
      "idle",
    );
  });
  test("조회 중이면 loading", () => {
    expect(searchOutcome({ query: "도시", loading: true, results: [] })).toBe(
      "loading",
    );
  });
  test("결과가 있으면 results", () => {
    expect(
      searchOutcome({ query: "도시", loading: false, results: ["도시공학과"] }),
    ).toBe("results");
  });
  test("결과가 없으면 직접 입력 분기(empty)", () => {
    expect(
      searchOutcome({
        query: "도시데이터융합학과",
        loading: false,
        results: [],
      }),
    ).toBe("empty");
  });
});

describe("pushUniversity", () => {
  const a = { name: "서울시립대학교", source: "search" as const };
  const b = { name: "건국대학교", source: "search" as const };
  const c = { name: "한양대학교", source: "search" as const };
  test("두 곳까지 쌓인다", () => {
    expect(pushUniversity([a], b)).toEqual([a, b]);
  });
  test("세 번째를 고르면 가장 먼저 고른 대학이 빠진다", () => {
    expect(pushUniversity([a, b], c)).toEqual([b, c]);
  });
  test("같은 대학은 다시 넣지 않는다", () => {
    expect(pushUniversity([a, b], a)).toEqual([a, b]);
  });
});

describe("toggleOption", () => {
  test("없으면 더하고 있으면 뺀다", () => {
    expect(toggleOption([], "글쓰기와 비평")).toEqual(["글쓰기와 비평"]);
    expect(
      toggleOption(["글쓰기와 비평", "설계와 만들기"], "글쓰기와 비평"),
    ).toEqual(["설계와 만들기"]);
  });
});

describe("searchUniversities", () => {
  test("입력 그대로 대학 검색을 부르고 이름 목록을 돌려준다", async () => {
    respond({ items: ["고려대", "고려대(세종)"] });
    const signal = new AbortController().signal;
    expect(await searchUniversities("고려대학교", signal)).toEqual([
      "고려대",
      "고려대(세종)",
    ]);
    expect(mocks.get).toHaveBeenCalledWith("growth/survey-search", {
      searchParams: { kind: "university", term: "고려대학교" },
      signal,
    });
  });

  test("공백뿐인 검색어는 묻지 않는다", async () => {
    expect(await searchUniversities("   ")).toEqual([]);
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

describe("searchDepartments", () => {
  test("앞뒤 공백을 자르고 학과 검색을 부른다", async () => {
    respond({ items: ["경영학과", "경영학부"] });
    expect(await searchDepartments(" 경영 ")).toEqual(["경영학과", "경영학부"]);
    expect(mocks.get).toHaveBeenCalledWith("growth/survey-search", {
      searchParams: { kind: "department", term: "경영" },
      signal: undefined,
    });
  });

  test("서버가 실패하면 던진다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    await expect(searchDepartments("경영")).rejects.toThrow("boom");
  });
});
