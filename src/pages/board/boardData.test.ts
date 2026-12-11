import { describe, expect, test } from "vitest";
import { formatBoardDate } from "@/pages/board/boardData";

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
