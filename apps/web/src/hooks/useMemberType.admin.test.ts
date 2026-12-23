// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { profileRow } = vi.hoisted(() => ({
  profileRow: {
    current: {} as Record<string, unknown>,
    error: null as Error | null,
  },
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "u1", isReady: true }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    // apps/web/src/lib/queryClient.ts가 모듈 로드 시점에 구독한다.
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

// 프로필은 GET /api/mypage/profile 로 읽는다.
vi.mock("@/lib/http/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/http/client")>();
  return {
    ...actual,
    api: {
      get: () => ({
        json: async () => {
          if (profileRow.error) throw profileRow.error;
          return profileRow.current;
        },
      }),
    },
  };
});

import { useMemberType } from "@/hooks/useMemberType";
import { ApiError } from "@/lib/http/client";

describe("useMemberType 관리자 통과", () => {
  beforeEach(() => {
    profileRow.current = {};
    profileRow.error = null;
  });

  it("role=admin 은 member_type 이 비어 있어도 student 로 판정된다", async () => {
    profileRow.current = { member_type: "", role: "admin" };
    const { result } = renderHook(() => useMemberType());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.memberType).toBe("student");
  });

  it("일반 mentor 는 그대로 mentor 다", async () => {
    profileRow.current = { member_type: "mentor", role: "user" };
    const { result } = renderHook(() => useMemberType());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.memberType).toBe("mentor");
  });

  it("앞뒤 공백이 있는 member_type 도 다듬어서 판정한다", async () => {
    profileRow.current = { member_type: " Parent ", role: "user" };
    const { result } = renderHook(() => useMemberType());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.memberType).toBe("parent");
  });

  it("kind는 다듬은 member_type의 유형이고 관리자는 학생 경로의 student다", async () => {
    profileRow.current = { member_type: " Parent ", role: "user" };
    const parent = renderHook(() => useMemberType());
    await waitFor(() => expect(parent.result.current.loading).toBe(false));
    expect(parent.result.current.kind).toBe("parent");

    profileRow.current = { member_type: "", role: "admin" };
    const admin = renderHook(() => useMemberType());
    await waitFor(() => expect(admin.result.current.loading).toBe(false));
    expect(admin.result.current.kind).toBe("student");
  });

  it("유형이 비어 있으면 kind는 unset이다", async () => {
    profileRow.current = { member_type: "", role: "user" };
    const { result } = renderHook(() => useMemberType());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.kind).toBe("unset");
  });

  it("프로필 행이 없으면(404) 오류 없이 유형 미설정으로 본다", async () => {
    profileRow.error = new ApiError({
      status: 404,
      code: "NOT_FOUND",
      detail: "프로필을 찾을 수 없습니다.",
    });
    const { result } = renderHook(() => useMemberType());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.kind).toBe("unset");
  });

  it("읽기에 실패하면 error 를 돌려주고 유형은 비운다", async () => {
    profileRow.error = new ApiError({
      status: 500,
      code: "INTERNAL_ERROR",
      detail: "잠시 후 다시 시도해 주세요.",
    });
    const { result } = renderHook(() => useMemberType());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe(profileRow.error);
    expect(result.current.memberType).toBeNull();
    expect(result.current.kind).toBeNull();
  });
});
