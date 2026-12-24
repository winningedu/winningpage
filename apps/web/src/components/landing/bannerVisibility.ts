// 홈 배너(banners, home_side_banners) 노출 판정. 두 테이블이 같은 규칙을 쓴다(각각 따로 판정).

import { ymdIn } from "@winning/core/time/day.js";
import { browserTimeZone } from "@winning/core/time/zone.js";

interface BannerPeriod {
  start_date?: string | null;
  end_date?: string | null;
}

interface BannerTarget {
  tenant_id?: string | null;
}

// 배너 노출 기간 판정에 쓰는 오늘. 시작일과 종료일은 운영자가 입력한 날짜(date)라
// 보는 사람의 브라우저 시간대 달력으로 판정한다.
export function bannerTodayYmd(
  now: Date = new Date(),
  timeZone: string = browserTimeZone(),
): string {
  return ymdIn(now, timeZone);
}

// 노출 기간 판정. today 는 보는 사람 시간대 기준 YYYY-MM-DD. 시작일과 종료일 당일은 포함하고,
// 둘 다 비면 항상 노출한다(home_side_banners 조회의 start_date/end_date or 필터와 같은 규칙).
export function isBannerInPeriod(banner: BannerPeriod, today: string): boolean {
  if (banner.start_date && banner.start_date > today) return false;
  if (banner.end_date && banner.end_date < today) return false;
  return true;
}

// 노출 판정. 기간 밖 배너를 먼저 걸러낸 뒤 대상을 정한다(기획 #26, 대체 방식).
// 내 기관(matchedTenantIds) 배너가 1개 이상이면 그 배너만, 없으면 공통(tenant_id 없음)
// 배너를 보여준다. 비로그인과 rpc 실패는 호출부(useMatchedTenantIds)가 빈 목록으로
// 확정하므로 공통 배너만 남는다. 표시 전용이며 정본 접근 제어가 아니다.
export function selectVisibleBanners<T extends BannerTarget & BannerPeriod>(
  banners: T[],
  today: string,
  matchedTenantIds: string[],
): T[] {
  const matched = new Set(matchedTenantIds);
  const active = banners.filter((banner) => isBannerInPeriod(banner, today));
  const mine = active.filter(
    (banner) => banner.tenant_id && matched.has(banner.tenant_id),
  );
  if (mine.length > 0) return mine;
  return active.filter((banner) => !banner.tenant_id);
}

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
    const saved = { ...hiddenPopups(), [id]: bannerTodayYmd() };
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
