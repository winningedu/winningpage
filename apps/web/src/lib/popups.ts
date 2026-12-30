// 본 사이트(Home)와 프리미엄 팝업의 노출 규칙. 오늘은 보는 사람 시간대의 달력 날짜다.

import { ymdIn } from "@winning/core/time/day.js";
import { browserTimeZone } from "@winning/core/time/zone.js";

// 팝업 동시 노출 상한. 어드민 팝업 관리 guideText("동시 노출: 최대 3개")와 맞춘다.
const MAX_VISIBLE_POPUPS = 3;

function hiddenPopups(): Record<string, string> {
  try {
    const saved = localStorage.getItem("hiddenPopupIds");
    return saved ? JSON.parse(saved) : {};
  } catch {
    return {};
  }
}

/** "오늘 하루 보지 않기". localStorage 를 못 쓰는 환경에서는 저장하지 않는다. */
export function hidePopupToday(id: string) {
  try {
    const saved = {
      ...hiddenPopups(),
      [id]: ymdIn(new Date(), browserTimeZone()),
    };
    localStorage.setItem("hiddenPopupIds", JSON.stringify(saved));
  } catch {
    // 저장하지 못해도 화면에서는 닫힌다.
  }
}

/** 상위 3장을 먼저 확정한 뒤 오늘 숨긴 것을 뺀다. 1장을 숨겼다고 4번째 행이 올라오지 않는다. */
export function popupsForToday<
  T extends {
    id: string;
    image_url: string | null;
    mobile_image_url: string | null;
  },
>(items: T[], today: string): T[] {
  const hidden = hiddenPopups();
  return items
    .filter((popup) => popup.image_url || popup.mobile_image_url)
    .slice(0, MAX_VISIBLE_POPUPS)
    .filter((popup) => hidden[popup.id] !== today);
}
