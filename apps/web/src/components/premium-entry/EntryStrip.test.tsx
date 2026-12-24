import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EntryStrip from "@/components/premium-entry/EntryStrip";
import {
  ENTRY_A,
  json,
  stubFetch,
  stubLocation,
} from "@/lib/premium-entry/entry.testkit";
import { STUDENT_LIST_PATH } from "@/lib/premium-entry/state";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
    },
  },
}));

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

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
      render(<EntryStrip />);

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
    const { container } = render(<EntryStrip />);

    expect(container.childElementCount).toBe(0);
  });
});
