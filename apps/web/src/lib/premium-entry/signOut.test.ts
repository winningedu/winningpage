// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";
import "@/lib/queryClient";
import { ENTRY_A, stubLocation } from "@/lib/premium-entry/entry.testkit";
import {
  currentEntry,
  releaseRequests,
  saveEntry,
} from "@/lib/premium-entry/state";

const auth = vi.hoisted(() => ({ emit: (_event: string) => {} }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: (listener: (event: string, session: null) => void) => {
        auth.emit = (event) => listener(event, null);
      },
      getSession: async () => ({ data: { session: null } }),
    },
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("로그아웃", () => {
  test("진입 상태와 연동값을 비우고 문서를 새로 연다", () => {
    const location = stubLocation();
    saveEntry(ENTRY_A);
    sessionStorage.setItem("growth:handoff", "{}");

    auth.emit("SIGNED_OUT");

    expect(currentEntry()).toBeNull();
    expect(sessionStorage.getItem("growth:handoff")).toBeNull();
    expect(location.replace).toHaveBeenCalledWith("/");
  });

  test("저장소를 비울 수 없어도 문서를 새로 연다", () => {
    releaseRequests();
    const location = stubLocation();
    saveEntry(ENTRY_A);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(() => auth.emit("SIGNED_OUT")).not.toThrow();

    expect(location.replace).toHaveBeenCalledWith("/");
  });
});
