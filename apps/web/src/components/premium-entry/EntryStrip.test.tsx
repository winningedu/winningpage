import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EntryStrip from "@/components/premium-entry/EntryStrip";
import {
  ENTRY_A,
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
      const fetchSpy = stubFetch();
      render(<EntryStrip />);

      fireEvent.click(screen.getByRole("button", { name }));

      await waitFor(() =>
        expect(location.replace).toHaveBeenCalledWith(STUDENT_LIST_PATH),
      );
      expect(
        fetchSpy.mock.calls.map(([request]) => new URL(request.url).pathname),
      ).toEqual(["/api/console/entry/end"]);
      expect(sessionStorage.getItem("premium-entry")).toBeNull();
    },
  );

  it("진입이 아니면 아무것도 그리지 않는다", () => {
    const { container } = render(<EntryStrip />);

    expect(container.childElementCount).toBe(0);
  });
});
