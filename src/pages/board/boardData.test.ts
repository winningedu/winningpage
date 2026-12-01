import { beforeEach, describe, expect, test, vi } from "vitest";

const post = vi.fn();
vi.mock("@/lib/http/client", () => ({
  api: { post: (...a: unknown[]) => post(...a), get: vi.fn() },
}));

import { formatBoardDate, incrementBoardView } from "./boardData";

describe("formatBoardDate", () => {
  test("같은 순간을 보는 사람의 시간대 날짜로 표기한다", () => {
    const instant = "2026-11-30T16:00:00Z";
    expect(formatBoardDate(instant, "Asia/Seoul")).toBe("2026-12-01");
    expect(formatBoardDate(instant, "America/Los_Angeles")).toBe("2026-11-30");
  });

  test("파싱 불가 값은 원문 앞 10자를 돌려주고 빈 값은 빈 문자열이다", () => {
    expect(formatBoardDate("not-a-date-value")).toBe("not-a-date");
    expect(formatBoardDate(null)).toBe("");
  });
});

describe("incrementBoardView", () => {
  beforeEach(() => {
    post.mockReset();
    post.mockReturnValue({ json: async () => ({ view_count: 3 }) });
  });

  test("서버 라우트에 테이블과 id 를 보낸다(시간대는 api 클라이언트 헤더가 싣는다)", async () => {
    await incrementBoardView("notices", "abc");
    expect(post).toHaveBeenCalledWith("board/view", {
      json: { source: "notices", id: "abc" },
    });
  });

  test("실패해도 던지지 않는다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    post.mockReturnValue({
      json: async () => {
        throw new Error("network");
      },
    });
    await expect(incrementBoardView("notices", "abc")).resolves.toBeUndefined();
  });

  test("허용 밖 source 는 요청하지 않는다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await incrementBoardView("profiles", "abc");
    expect(post).not.toHaveBeenCalled();
  });
});
