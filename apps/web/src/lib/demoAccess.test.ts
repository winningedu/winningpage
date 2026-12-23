// getDemoAccessState: 세션이 없으면 guest, 프로필 role 이 admin 이면 admin, 그 밖은 member 다.
// 프로필은 GET /api/mypage/profile 로 읽는다. 서버가 오류로 답하면 member, 응답이 아예 없으면(네트워크) guest 다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  get: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

import { getDemoAccessState } from "@/lib/demoAccess";
import { ApiError } from "@/lib/http/client";

const signedIn = () =>
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u1" } } },
  });
const profileIs = (value: unknown) =>
  mocks.get.mockReturnValue({ json: async () => value });
const profileFails = (status: number | null) =>
  mocks.get.mockReturnValue({
    json: async () => {
      throw new ApiError({ status, code: "X", detail: "x" });
    },
  });

describe("getDemoAccessState", () => {
  beforeEach(() => {
    mocks.getSession.mockReset();
    mocks.get.mockReset();
  });

  test("세션이 없으면 guest 이고 프로필을 읽지 않는다", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });

    expect(await getDemoAccessState()).toBe("guest");
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("role 이 admin 이면 admin 이다", async () => {
    signedIn();
    profileIs({ role: "admin" });

    expect(await getDemoAccessState()).toBe("admin");
    expect(mocks.get.mock.calls[0]?.[0]).toBe("mypage/profile");
  });

  test("admin 이 아닌 role 은 member 다", async () => {
    signedIn();
    profileIs({ role: "user" });

    expect(await getDemoAccessState()).toBe("member");
  });

  test("서버가 오류로 답하면 member 다", async () => {
    signedIn();
    profileFails(404);

    expect(await getDemoAccessState()).toBe("member");
  });

  test("응답이 아예 없으면(네트워크 장애) guest 로 강등한다", async () => {
    signedIn();
    profileFails(null);

    expect(await getDemoAccessState()).toBe("guest");
  });
});
