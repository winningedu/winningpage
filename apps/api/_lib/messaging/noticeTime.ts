// 알림톡 본문에 쓰는 일시 문구.

/** "2026년 12월 1일 오후 3:05". 시간대는 받는 사람 것을 받는다. */
export function formatNoticeTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone,
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(instant);
}
