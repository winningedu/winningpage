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

import {
  ALL_CATEGORY,
  fetchColumnById,
  fetchColumnCategories,
  getCategoryLabel,
} from "./columnData";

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
});

describe("fetchColumnCategories", () => {
  beforeEach(() => get.mockReset());

  it("서버가 준 활성 label 배열을 그대로 돌려준다", async () => {
    get.mockReturnValue({ json: async () => ({ items: ["A", "B"] }) });
    expect(await fetchColumnCategories()).toEqual(["A", "B"]);
    expect(get).toHaveBeenCalledWith("board/column-categories");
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

describe("fetchColumnById", () => {
  beforeEach(() => get.mockReset());

  it("서버가 404 를 주면 null 이고 로그를 남기지 않는다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { ApiError } = await import("@/lib/http/client");
    get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: 404, code: "NOT_FOUND", detail: "x" });
      },
    });
    expect(await fetchColumnById("zz")).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });

  it("id 를 문자열 query 로 보내고 item 을 돌려준다", async () => {
    get.mockReturnValue({ json: async () => ({ item: { id: "7" } }) });
    expect(await fetchColumnById(7)).toEqual({ id: "7" });
    expect(get).toHaveBeenCalledWith("board/column", {
      searchParams: { id: "7" },
    });
  });
});
