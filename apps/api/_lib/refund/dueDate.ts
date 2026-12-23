// 청약철회 환급의 처리 기한(REV-01-2#6). 요청일 다음 날부터 세어 3영업일째 날이다.
// 토요일과 일요일만 뺀다. 공휴일 자료가 없어 공휴일도 영업일로 세므로, 기한이 실제보다 늦게 보이지는 않는다.

import { addDaysYmd } from "@winning/core/time/day.js";

const BUSINESS_DAYS = 3;

export function withdrawalRefundDueDate(requestDate: string): string {
  let date = requestDate;
  for (let left = BUSINESS_DAYS; left > 0; ) {
    date = addDaysYmd(date, 1);
    // 달력 날짜는 UTC 자정으로 읽히므로 요일도 UTC 로 읽는다.
    const weekday = new Date(date).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return date;
}
