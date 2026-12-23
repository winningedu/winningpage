// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(),
  getSession: vi.fn(),
  useAuth: vi.fn(),
  fetchProfile: vi.fn(),
}));
const mockSignOut = mocks.signOut;

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signOut: mocks.signOut,
      getSession: mocks.getSession,
      // apps/web/src/lib/queryClient.ts가 모듈 로드 시점에 구독한다.
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));
vi.mock("@/context/AuthProvider", () => ({ useAuth: mocks.useAuth }));
vi.mock("@/components/Header", () => ({
  fetchProfile: mocks.fetchProfile,
  getCsatDay: vi.fn(),
}));

import { signOutB2B, useB2BAccount } from "@/components/b2b/useB2BAccount";
import { adminMe, problem, stubApi } from "@/pages/console/testUtils";

beforeEach(() => {
  localStorage.clear();
  mockSignOut.mockReset();
  mockSignOut.mockResolvedValue({ error: null });
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u1" }, access_token: "tok" } },
  });
  mocks.useAuth.mockReturnValue({ user: { id: "u1" }, isReady: true });
  mocks.fetchProfile.mockResolvedValue({
    member_type: "teacher",
    role: null,
    name: "최민정",
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("signOutB2B", () => {
  it("로그아웃하면 학습진단 초안만 모두 지운다", async () => {
    localStorage.setItem("diagnosis-draft:u1", "{}");
    localStorage.setItem("diagnosis-draft:u2", "{}");
    localStorage.setItem("other-key", "keep");

    await signOutB2B();

    expect(mockSignOut).toHaveBeenCalledWith({ scope: "local" });
    expect(localStorage.getItem("diagnosis-draft:u1")).toBeNull();
    expect(localStorage.getItem("diagnosis-draft:u2")).toBeNull();
    expect(localStorage.getItem("other-key")).toBe("keep");
  });
});

describe("useB2BAccount 학생 계정", () => {
  it("소속 기관 이름을 GET /api/mypage/tenant 로 읽고, 프로필 읽기와 함께 시작한다", async () => {
    let resolveProfile: (value: unknown) => void = () => {};
    mocks.fetchProfile.mockReturnValue(
      new Promise((resolve) => {
        resolveProfile = resolve;
      }),
    );
    const calls = stubApi({
      "GET /api/mypage/tenant": { body: { tenant: { name: "세종고등학교" } } },
    });

    const { result } = renderHook(() => useB2BAccount());

    // 프로필 읽기가 끝나기 전에 소속 읽기가 이미 나가 있다.
    await waitFor(() =>
      expect(calls.map((call) => call.key)).toContain("GET /api/mypage/tenant"),
    );
    resolveProfile({ member_type: "student", role: "user", name: "홍길동" });

    await waitFor(() => expect(result.current.status).toBe("student"));
    expect(result.current).toMatchObject({
      name: "홍길동",
      orgName: "세종고등학교",
    });
  });

  it("소속이 없거나 읽기가 실패하면 기관 칩은 없다", async () => {
    mocks.fetchProfile.mockResolvedValue({
      member_type: "student",
      role: "user",
      name: "홍길동",
    });
    stubApi({ "GET /api/mypage/tenant": { body: { tenant: null } } });

    const { result } = renderHook(() => useB2BAccount());

    await waitFor(() => expect(result.current.status).toBe("student"));
    expect(result.current).toMatchObject({ orgName: null });
  });
});

describe("useB2BAccount 선생님 계정", () => {
  it("콘솔 me 를 읽어 이름, 역할, 기관을 돌려준다", async () => {
    stubApi({ "GET /api/console/me": { body: adminMe } });

    const { result } = renderHook(() => useB2BAccount());

    await waitFor(() => expect(result.current.status).toBe("teacher"));
    expect(result.current).toMatchObject({
      status: "teacher",
      name: "최민정",
      orgName: "한빛고등학교",
    });
  });

  it("me 읽기가 실패하면 이름 칩만 보이는 other 로 둔다", async () => {
    stubApi({
      "GET /api/console/me": problem(403, "NOT_CONSOLE", "권한이 없습니다."),
    });

    const { result } = renderHook(() => useB2BAccount());

    await waitFor(() => expect(result.current.status).toBe("other"));
    expect(result.current).toMatchObject({ name: "최민정" });
  });
});
