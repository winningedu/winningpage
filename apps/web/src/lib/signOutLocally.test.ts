// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { signOutLocally } from "@/lib/signOutLocally";

const signOut = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { signOut, onAuthStateChange: () => {} } },
}));

describe("signOutLocally", () => {
  it("이 브라우저의 세션과 헤더 프로필 캐시를 지운다", async () => {
    localStorage.setItem("sb-test-auth-token", "x");
    localStorage.setItem("winning-header-profile", "{}");
    localStorage.setItem("schoolmentor.savedLoginId", "kim");
    sessionStorage.setItem("supabase.x", "x");

    await signOutLocally();

    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(localStorage.getItem("sb-test-auth-token")).toBeNull();
    expect(localStorage.getItem("winning-header-profile")).toBeNull();
    expect(sessionStorage.getItem("supabase.x")).toBeNull();
    expect(localStorage.getItem("schoolmentor.savedLoginId")).toBe("kim");
  });
});
