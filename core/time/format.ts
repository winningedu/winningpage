/**
 * 화면 표시용 날짜 서식 (순수 함수, React 없음)
 *
 * 시간대를 생략하면 브라우저 시간대로 보여 준다.
 */

import { ymdIn } from "#core/time/day.js";
import { browserTimeZone } from "#core/time/zone.js";

/** tz 의 YYYY-MM-DD. */
export function formatDate(instant: Date | string, tz?: string): string {
  return ymdIn(instant, tz ?? browserTimeZone());
}

/**
 * 이용 만료 시각(expires_at, 배타 상한)의 마지막 이용일 YYYY-MM-DD.
 * 상한보다 1ms 앞선 순간이 tz 에서 속한 날이다. 시간대를 생략하면 브라우저 시간대.
 */
export function lastUsableDay(expiresAt: Date | string, tz?: string): string {
  const lastInstant = new Date(new Date(expiresAt).getTime() - 1);
  return ymdIn(lastInstant, tz ?? browserTimeZone());
}

/** tz 의 YYYY-MM-DD HH:mm (24시간). */
export function formatDateTime(instant: Date | string, tz?: string): string {
  const zoneName = tz ?? browserTimeZone();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zoneName,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${ymdIn(instant, zoneName)} ${get("hour")}:${get("minute")}`;
}

/** tz 의 "2026. 12. 10. 22:09" (관리자 화면 표기, 24시간). */
export function formatDateTimeDotted(
  instant: Date | string,
  tz?: string,
): string {
  const [ymd, hm] = formatDateTime(instant, tz).split(" ");
  return `${ymd.replaceAll("-", ". ")}. ${hm}`;
}
