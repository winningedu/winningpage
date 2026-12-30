import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EntryStrip from "@/components/premium-entry/EntryStrip";
import "@/lib/queryClient";
import {
  ENTRY_A,
  json,
  stubFetch,
  stubLocation,
} from "@/lib/premium-entry/entry.testkit";
import {
  currentEntry,
  releaseRequests,
  STUDENT_LIST_PATH,
  saveEntry,
} from "@/lib/premium-entry/state";
import { IDLE_LOGOUT_MS } from "@/pages/console/useIdleLogout";

const auth = vi.hoisted(() => ({
  emit: (_event: string) => {},
  signOut: vi.fn(async (_options: { scope: string }) => {
    auth.emit("SIGNED_OUT");
    return { error: null };
  }),
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      onAuthStateChange: (listener: (event: string, session: null) => void) => {
        auth.emit = (event) => listener(event, null);
      },
      signOut: auth.signOut,
    },
  },
}));

const renderStrip = () =>
  render(
    <MemoryRouter>
      <EntryStrip />
    </MemoryRouter>,
  );

beforeEach(() => {
  releaseRequests();
  sessionStorage.clear();
  localStorage.clear();
  auth.signOut.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("학생 계정 진입 표시줄", () => {
  it.each(["학생 바꾸기", "학생 계정에서 나가기"])(
    "%s 를 누르면 진입을 끝내고 담당 학생 목록으로 간다",
    async (name) => {
      sessionStorage.setItem("premium-entry", JSON.stringify(ENTRY_A));
      const location = stubLocation();
      let sent: unknown;
      const fetchSpy = stubFetch(async (request) => {
        sent = await request.clone().json();
        return json({ ended: true });
      });
      renderStrip();

      fireEvent.click(screen.getByRole("button", { name }));

      await waitFor(() =>
        expect(location.replace).toHaveBeenCalledWith(STUDENT_LIST_PATH),
      );
      expect(
        fetchSpy.mock.calls.map(([request]) => new URL(request.url).pathname),
      ).toEqual(["/api/console/entry/end"]);
      // 다른 탭의 진입을 닫지 않게 이 탭의 진입 id 를 싣는다.
      expect(sent).toEqual({ sessionId: ENTRY_A.sessionId });
      expect(sessionStorage.getItem("premium-entry")).toBeNull();
    },
  );

  it("진입이 아니면 아무것도 그리지 않는다", () => {
    const { container } = renderStrip();

    expect(container.childElementCount).toBe(0);
  });
});

describe("진입 중의 유휴 로그아웃", () => {
  it("30분 동안 조작이 없으면 이 브라우저만 로그아웃하고 진입을 비운다", async () => {
    vi.useFakeTimers();
    const location = stubLocation();
    saveEntry(ENTRY_A);
    renderStrip();

    await act(() => vi.advanceTimersByTimeAsync(IDLE_LOGOUT_MS - 1));
    expect(auth.signOut).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(currentEntry()).toBeNull();
    expect(location.replace).toHaveBeenCalledWith("/");
  });

  it("진입이 아닌 학생은 로그아웃하지 않는다", async () => {
    vi.useFakeTimers();
    renderStrip();

    await act(() => vi.advanceTimersByTimeAsync(IDLE_LOGOUT_MS * 2));

    expect(auth.signOut).not.toHaveBeenCalled();
  });
});
