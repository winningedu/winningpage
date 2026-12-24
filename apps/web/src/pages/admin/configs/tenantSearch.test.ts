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

  const HQ = "00000000-0000-0000-0000-000000000000";
  const hq = { value: HQ, label: "본사" };
  const academy = { value: "t-1", label: "가 학원" };

  test.each(["", "본사", "ㅂㅅ"])(
    '검색어 "%s"에서는 "본사"가 맨 위에 나온다',
    async (q) => {
      await expect(searchTenantOptions({ q })).resolves.toEqual([hq, academy]);
    },
  );

  test('"부산"에서는 "본사"가 나오지 않는다', async () => {
    await expect(searchTenantOptions({ q: "부산" })).resolves.toEqual([
      academy,
    ]);
  });

  test("ids 에서 본사를 빼고 묻고, 본사를 맨 위에 붙인다", async () => {
    await expect(
      searchTenantOptions({ ids: ["t-1", HQ] }, signal),
    ).resolves.toEqual([hq, academy]);
    expect(mocks.get).toHaveBeenCalledWith("admin/tenant-options", {
      searchParams: { ids: "t-1" },
      signal,
    });
  });

  test("ids 가 본사뿐이면 서버에 묻지 않는다", async () => {
    await expect(searchTenantOptions({ ids: [HQ] })).resolves.toEqual([hq]);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test('tenants 권한이 없으면(403) "본사"만 나온다', async () => {
    mocks.json.mockRejectedValue(apiError(403));

    await expect(searchTenantOptions({ q: "" })).resolves.toEqual([hq]);
  });

  test("그 밖의 오류는 그대로 던진다", async () => {
    mocks.json.mockRejectedValue(apiError(500));

    await expect(searchTenantOptions({ q: "" })).rejects.toMatchObject({
      status: 500,
    });
  });
});
