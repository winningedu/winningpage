import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn(), getSession: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));

import { ApiError } from "@/lib/http/client";
import { useMyPageProfile } from "@/pages/mypage/useMyPageProfile";

const PROFILE = {
  id: "u1",
  name: "김학생",
  email: "a@example.com",
  phone: "01012345678",
  guardian_phone: null,
  region: "서울",
  school_type: "고등학교",
  school_name: "가나고",
  member_type: "student",
  role: "user",
  birth_date: null,
  gender: null,
  time_zone: "Asia/Seoul",
  marketing_agreed: null,
  ads_agreed: null,
};

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.getSession.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("useMyPageProfile", () => {
  it("세션이 없으면 /login 으로 보내고 프로필을 읽지 않는다", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    const navigate = vi.fn();

    renderHook(() => useMyPageProfile(navigate), { wrapper: createWrapper() });

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith("/login", { replace: true }),
    );
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("세션 사용자의 프로필을 GET /api/mypage/profile 로 읽어 셸이 쓰는 칸만 채운다", async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "u1", email: "a@example.com" } } },
    });
    mocks.get.mockResolvedValue(PROFILE);

    const { result } = renderHook(() => useMyPageProfile(vi.fn()), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toEqual({ id: "u1", email: "a@example.com" });
    expect(result.current.profile).toEqual({
      id: "u1",
      name: "김학생",
      email: "a@example.com",
      phone: "01012345678",
      region: "서울",
      school_type: "고등학교",
      school_name: "가나고",
      member_type: "student",
      role: "user",
    });
    expect(mocks.get.mock.calls[0]?.[0]).toBe("mypage/profile");
  });

  it("프로필 읽기에 실패하면 세션 정보로 채운다", async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "u1", email: "a@example.com" } } },
    });
    mocks.get.mockRejectedValue(
      new ApiError({ status: 404, code: "NOT_FOUND", detail: "x" }),
    );

    const { result } = renderHook(() => useMyPageProfile(vi.fn()), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.profile).toEqual({
      id: "u1",
      name: null,
      email: "a@example.com",
      phone: null,
      region: null,
      school_type: null,
      school_name: null,
      member_type: null,
      role: "user",
    });
  });
});
