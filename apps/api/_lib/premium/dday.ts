// 이용 종료일까지 남은 날수. 지정 기록에 저장된 시간대의 오늘부터 센다. 종료일은 0 이다.

import { diffDaysYMD } from "@winning/core/goal/calc/index.js";
import { ymdIn } from "@winning/core/time/day.js";

interface PremiumPeriod {
  endDate: string;
  timeZone: string;
}

// 학생과 학부모에게는 이 날수부터 보인다.
const MEMBER_VISIBLE_DAYS = 60;

export function premiumDday(
  { endDate, timeZone }: PremiumPeriod,
  audience: "consultant" | "member",
  now: Date = new Date(),
): number | null {
  const days = diffDaysYMD(ymdIn(now, timeZone), endDate);
  return audience === "member" && days > MEMBER_VISIBLE_DAYS ? null : days;
}
