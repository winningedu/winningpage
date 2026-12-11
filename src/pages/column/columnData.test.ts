import { beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.fn();

vi.mock("@/lib/http/client", () => ({
  ApiError: class ApiError extends Error {
    readonly status: number | null;
    constructor(init: { status: number | null }) {
      super("api");
      this.status = init.status;
    }
  },
  api: { get: (...args: unknown[]) => get(...args) },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { onAuthStateChange: () => undefined } },
}));

import {
  ALL_CATEGORY,
  fetchColumnCategories,
  getCategoryLabel,
} from "@/pages/column/columnData";

describe("getCategoryLabel", () => {
  it("목록에 있는 category 는 그대로 돌려준다", () => {
    expect(getCategoryLabel({ category: "교육청소식" }, ["교육청소식"])).toBe(
      "교육청소식",
    );
  });

  it("목록에 없는 category 는 전체로 취급한다", () => {
    expect(getCategoryLabel({ category: "삭제된 칩" }, ["교육청소식"])).toBe(
      ALL_CATEGORY,
    );
  });

  it("category 가 null 이면 전체로 취급한다", () => {
    expect(getCategoryLabel({ category: null }, ["교육청소식"])).toBe(
      ALL_CATEGORY,
    );
  });
});

describe("fetchColumnCategories", () => {
  beforeEach(() => get.mockReset());

  it("서버가 준 활성 label 배열을 signal 과 함께 읽어 돌려준다", async () => {
    get.mockReturnValue({
      json: async (schema: { parse: (v: unknown) => unknown }) =>
        schema.parse({ items: ["A", "B"] }),
    });
    expect(await fetchColumnCategories()).toEqual(["A", "B"]);
    expect(get).toHaveBeenCalledWith("board/column-categories", {
      signal: expect.any(AbortSignal),
    });
  });

  it("조회가 실패하면 빈 배열로 대체한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    get.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    expect(await fetchColumnCategories()).toEqual([]);
  });
});
