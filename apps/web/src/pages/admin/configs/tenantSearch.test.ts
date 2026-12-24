import { beforeEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "@/lib/http/client";
import { searchTenantOptions } from "@/pages/admin/configs/tenantSearch";

const mocks = vi.hoisted(() => ({ get: vi.fn(), json: vi.fn() }));

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => {
      mocks.get(...args);
      return { json: () => mocks.json() };
    },
  },
}));

const apiError = (status: number) =>
  new ApiError({ status, code: "X", detail: "실패" });

const signal = new AbortController().signal;

beforeEach(() => {
  mocks.get.mockReset();
  mocks.json.mockReset();
  mocks.json.mockResolvedValue({ items: [{ id: "t-1", name: "가 학원" }] });
});

describe("searchTenantOptions", () => {
  test.each([
    ["검색어", { q: "ㅈㄷㅊ" }, { searchParams: { q: "ㅈㄷㅊ" }, signal }],
    ["빈 검색어", { q: "" }, { searchParams: {}, signal }],
    [
      "id 목록",
      { ids: ["t-1", "t-2"] },
      { searchParams: { ids: "t-1,t-2" }, signal },
    ],
  ])(
    "%s를 서버에 보내고 value, label 로 옮긴다",
    async (_name, search, options) => {
      await expect(searchTenantOptions(search, signal)).resolves.toEqual([
        { value: "t-1", label: "가 학원" },
      ]);
      expect(mocks.get).toHaveBeenCalledWith("admin/tenant-options", options);
    },
  );

  test("tenants 권한이 없으면(403) 빈 목록이다", async () => {
    mocks.json.mockRejectedValue(apiError(403));

    await expect(searchTenantOptions({ q: "" })).resolves.toEqual([]);
  });

  test("그 밖의 오류는 그대로 던진다", async () => {
    mocks.json.mockRejectedValue(apiError(500));

    await expect(searchTenantOptions({ q: "" })).rejects.toMatchObject({
      status: 500,
    });
  });
});
