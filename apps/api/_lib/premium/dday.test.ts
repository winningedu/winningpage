// 이용 종료일까지 남은 날수. 컨설턴트는 늘, 학생과 학부모는 60일 전부터 본다.

import { describe, expect, test } from "vitest";
import { premiumDday } from "#api/_lib/premium/dday.js";

const period = { endDate: "2026-12-31", timeZone: "Asia/Seoul" }; // tz-literal-ok: 지정 기록에 저장된 시간대 예시
const at = (instant: string) => new Date(instant);

describe("premiumDday", () => {
  test("counts from today in the designation time zone, and the end date is 0", () => {
    // 서울은 이미 12월 31일이다.
    expect(premiumDday(period, "consultant", at("2026-12-30T16:00:00Z"))).toBe(
      0,
    );
    expect(premiumDday(period, "consultant", at("2026-12-30T01:00:00Z"))).toBe(
      1,
    );
  });

  test("a consultant sees it from any distance", () => {
    expect(premiumDday(period, "consultant", at("2026-01-01T01:00:00Z"))).toBe(
      364,
    );
  });

  test("a member sees it from 60 days before", () => {
    expect(premiumDday(period, "member", at("2026-11-01T01:00:00Z"))).toBe(60);
    expect(
      premiumDday(period, "member", at("2026-10-31T01:00:00Z")),
    ).toBeNull();
  });
});
