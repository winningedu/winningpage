// 기간 선택 팝업(REV-01-1)의 날짜 계산. 모두 달력 날짜(YYYY-MM-DD) 계산이다.
// "오늘"은 화면이 보는 사람의 브라우저 시간대로 정해 넘기고, 여기는 시간대를 모른다.

import { addDaysYmd } from "@winning/core/time/day.js";

export type PeriodPreset = "today" | "last7" | "last30";

export interface YmdRange {
  from: string;
  to: string;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function parts(ymd: string): [number, number, number] {
  const [y = 0, m = 0, d = 0] = ymd.split("-").map(Number);
  return [y, m, d];
}

function weekdayOf(ymd: string): number {
  const [y, m, d] = parts(ymd);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** 탭이 고르는 기간. 오늘은 오늘 하루, 최근 7일과 30일은 오늘을 빼고 7일 또는 30일 전부터 어제까지다. */
export function presetRange(preset: PeriodPreset, todayYmd: string): YmdRange {
  if (preset === "today") return { from: todayYmd, to: todayYmd };
  const days = preset === "last7" ? 7 : 30;
  return { from: addDaysYmd(todayYmd, -days), to: addDaysYmd(todayYmd, -1) };
}

/** 전기. 고른 기간과 같은 일수의 바로 앞 기간이다. */
export function previousPeriod(from: string, to: string): YmdRange {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  return { from: addDaysYmd(from, -days), to: addDaysYmd(from, -1) };
}

/** 머리 표기. "26.08.01 (토)" 형식이다. */
export function formatPickerDate(ymd: string): string {
  return `${ymd.slice(2).replaceAll("-", ".")} (${WEEKDAYS[weekdayOf(ymd)]})`;
}

/** 날짜 버튼의 접근 이름. "2026년 8월 1일" 형식이다. */
export function dayLabel(ymd: string): string {
  const [y, m, d] = parts(ymd);
  return `${y}년 ${m}월 ${d}일`;
}

/** "YYYY-MM" 달을 delta 달만큼 옮긴다. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = parts(`${month}-01`);
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

/** 한 달의 달력. 일요일부터 시작하는 주 배열이고 그 달이 아닌 칸은 null 이다. */
export function monthWeeks(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const cells: (string | null)[] = Array(weekdayOf(first)).fill(null);
  for (let day = first; day.startsWith(month); day = addDaysYmd(day, 1))
    cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) =>
    cells.slice(i * 7, i * 7 + 7),
  );
}
