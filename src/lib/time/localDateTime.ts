/**
 * 입력 칸(datetime-local)의 값과 순간(ISO Z) 사이 변환 (순수 함수, React 없음)
 *
 * 값은 "YYYY-MM-DDTHH:mm" 이고 tz 의 벽시계 시각이다. 화면은 tz 로 browserTimeZone() 을 넘긴다.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterOf(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(tz, f);
  }
  return f;
}

function partsIn(instant: Date | string, tz: string) {
  const parts = formatterOf(tz).formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
  };
}

/** instant 가 tz 에서 보이는 datetime-local 값(YYYY-MM-DDTHH:mm). */
export function localDateTimeIn(instant: Date | string, tz: string): string {
  const p = partsIn(instant, tz);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** tz 기준 오프셋(ms). 벽시계 시각을 UTC 로 읽은 값에서 순간을 뺀다. */
function offsetAt(ms: number, tz: string): number {
  const p = partsIn(new Date(ms), tz);
  const wall = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
  );
  return wall - (ms - (ms % 60_000));
}

/**
 * tz 의 datetime-local 값(YYYY-MM-DDTHH:mm)을 순간(ISO Z)으로 바꾼다.
 * 서머타임으로 없는 시각은 건너뛴 만큼 뒤의 실제 시각이 된다. 형식이 아니면 던진다.
 */
export function localDateTimeToUtc(value: string, tz: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) throw new Error("invalid datetime-local value");
  const [, y, mo, d, h, mi] = m.map(Number) as number[];
  const wall = Date.UTC(y as number, (mo as number) - 1, d, h, mi);
  const first = wall - offsetAt(wall, tz);
  // 첫 추정이 오프셋이 바뀌는 경계 너머면 그쪽 오프셋으로 한 번 더 맞춘다.
  const second = wall - offsetAt(first, tz);
  return new Date(Math.max(first, second)).toISOString();
}
