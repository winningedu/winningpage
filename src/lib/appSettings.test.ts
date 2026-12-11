import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { onAuthStateChange: () => undefined } },
}));

import { getAppSettingBool } from "@/lib/appSettings";
import { queryClient } from "@/lib/queryClient";

const respond = (value: unknown) =>
  mocks.get.mockReturnValue({
    json: async (schema: { parse: (v: unknown) => unknown }) =>
      schema.parse({ value }),
  });

beforeEach(() => {
  mocks.get.mockReset();
  queryClient.clear();
});

describe("getAppSettingBool", () => {
  test("키를 보내고 signal 과 함께 읽어 boolean 으로 돌려준다", async () => {
    respond("true");
    expect(await getAppSettingBool("signup_enabled")).toBe(true);
    expect(mocks.get).toHaveBeenCalledWith("admission/app-setting", {
      searchParams: { key: "signup_enabled" },
      signal: expect.any(AbortSignal),
    });
  });

  test("해석할 수 없는 값이나 조회 실패는 null 이다", async () => {
    respond("maybe");
    expect(await getAppSettingBool("signup_enabled")).toBeNull();
    queryClient.clear();
    mocks.get.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    expect(await getAppSettingBool("signup_enabled")).toBeNull();
  });
});
