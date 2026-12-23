// 기간 선택 팝업(REV-01-1)의 날짜 계산. 모두 달력 날짜(YYYY-MM-DD) 계산이라 시간대와 무관하다.

import { expect, test } from "vitest";
import {
  dayLabel,
  formatPickerDate,
  monthWeeks,
  presetRange,
  previousPeriod,
  shiftMonth,
} from "@/pages/admin/revenue/periodRange";

test("오늘은 오늘 하루다", () => {
  expect(presetRange("today", "2026-09-14")).toEqual({
    from: "2026-09-14",
    to: "2026-09-14",
  });
});

test("최근 7일은 오늘을 빼고 7일 전부터 어제까지다", () => {
  expect(presetRange("last7", "2026-09-14")).toEqual({
    from: "2026-09-07",
    to: "2026-09-13",
  });
});

// REV-01-1#4.3 최근 30일은 오늘을 빼고 30일 전부터 어제까지 30일이다.
test("최근 30일은 오늘을 빼고 30일 전부터 어제까지다", () => {
  expect(presetRange("last30", "2026-09-14")).toEqual({
    from: "2026-08-15",
    to: "2026-09-13",
  });
});

test("최근 30일은 달과 해를 넘긴다", () => {
  expect(presetRange("last30", "2026-01-10")).toEqual({
    from: "2025-12-11",
    to: "2026-01-09",
  });
});

test("최근 7일은 달과 해를 넘긴다", () => {
  expect(presetRange("last7", "2026-01-03")).toEqual({
    from: "2025-12-27",
    to: "2026-01-02",
  });
});

test("머리 날짜는 26.08.01 (토) 형식이다", () => {
  expect(formatPickerDate("2026-08-01")).toBe("26.08.01 (토)");
  expect(formatPickerDate("2026-12-06")).toBe("26.12.06 (일)");
});

test("날짜 버튼 이름은 연, 월, 일이다", () => {
  expect(dayLabel("2026-08-01")).toBe("2026년 8월 1일");
});

test("달력은 일요일부터 시작하는 주 단위이고 빈 칸은 null 이다", () => {
  // 2026-08-01 은 토요일이다.
  const weeks = monthWeeks("2026-08");
  expect(weeks[0]).toEqual([null, null, null, null, null, null, "2026-08-01"]);
  expect(weeks.at(-1)).toEqual([
    "2026-08-30",
    "2026-08-31",
    null,
    null,
    null,
    null,
    null,
  ]);
  expect(weeks.flat().filter(Boolean)).toHaveLength(31);
});

test("달 이동은 해를 넘긴다", () => {
  expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  expect(shiftMonth("2025-12", 1)).toBe("2026-01");
});

// U2. 전기는 같은 일수의 바로 앞 기간이다.
test.each([
  [
    "월말을 넘기는 기간",
    "2026-12-01",
    "2026-12-17",
    "2026-11-14",
    "2026-11-30",
  ],
  ["윤일 하루", "2028-03-01", "2028-03-01", "2028-02-29", "2028-02-29"],
  ["윤년 2월 전체", "2028-03-01", "2028-03-29", "2028-02-01", "2028-02-29"],
  ["하루짜리 기간", "2027-01-01", "2027-01-01", "2026-12-31", "2026-12-31"],
])("전기: %s", (_name, from, to, prevFrom, prevTo) => {
  expect(previousPeriod(from, to)).toEqual({ from: prevFrom, to: prevTo });
});
