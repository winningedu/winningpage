// 알림톡 일시 문구: 받는 사람 시간대로 쓴다.

import { describe, expect, test } from "vitest";
import { formatNoticeTime } from "#api/_lib/messaging/noticeTime.js";

const AT = new Date("2026-12-01T06:05:00Z");

describe("formatNoticeTime", () => {
  test("회원 시간대의 2026년 12월 1일 오후 3:05 형식", () => {
    expect(formatNoticeTime(AT, "Asia/Seoul")).toBe(
      "2026년 12월 1일 오후 3:05",
    );
    expect(formatNoticeTime(AT, "America/New_York")).toBe(
      "2026년 12월 1일 오전 1:05",
    );
  });
});
