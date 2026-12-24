import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import type { homeSideBannersItem } from "@winning/shared/site/home-side-banners.js";
import type { noticePreviewsItem } from "@winning/shared/site/notice-previews.js";
import type { popupsItem } from "@winning/shared/site/popups.js";
import type { programCategoriesItem } from "@winning/shared/site/program-categories.js";
import { HQ_TARGET_ID } from "@winning/shared/site/program-categories.js";
import type { universityAcceptancesItem } from "@winning/shared/site/university-acceptances.js";
import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import type { z } from "zod";
import AcceptanceSection from "@/components/landing/AcceptanceSection";
import {
  bannerTodayYmd,
  selectVisibleBanners,
} from "@/components/landing/bannerVisibility";
import ColumnNewsSection from "@/components/landing/ColumnNewsSection";
import HeroSection from "@/components/landing/HeroSection";
import MentorSection from "@/components/landing/MentorSection";
import NewsSection from "@/components/landing/NewsSection";
import PatentBadge from "@/components/landing/PatentBadge";
import ServicesSection from "@/components/landing/ServicesSection";
import { useHomeColumns } from "@/components/landing/useHomeColumns";
import { useHomeSectionCopy } from "@/components/landing/useHomeSectionCopy";
import VideoPlayerDialog from "@/components/landing/VideoPlayerDialog";
import { Dialog, DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { site } from "@/config/site";
import * as landingPreview from "@/data/landingPreview";
import type { NormalizedMentor } from "@/hooks/useHomeMentors";
import { useHomeMentors } from "@/hooks/useHomeMentors";
import { useMatchedTenantIds } from "@/lib/products";
import {
  useBanners,
  useCompanyNewsPreviews,
  useHomeSideBanners,
  useNoticePreviews,
  usePopups,
  useProgramCategories,
  useQueryErrorLog,
  useUniversityAcceptances,
} from "@/lib/site/hooks";
import { versionChecker } from "@/lib/version/runningVersion";
import {
  useFirstCheckDone,
  usePendingVersionId,
} from "@/lib/version/usePendingVersionId";
import { parseYoutubeVideoId } from "@/lib/youtube";

interface Banner {
  // banners.id는 실제로 bigint PK지만(uuid가 아니다) HeroSection.MainBanner의
  // React key 계약에 맞춰 fetchBanners()가 문자열로 변환해 담는다.
  id?: string;
  title?: string;
  highlight?: string | null;
  // 조회 직후 아래 fetchBanners()가 image_url이 있는 행만 남기므로 렌더
  // 시점엔 항상 값이 있다(HeroSection.MainBanner도 같은 계약).
  image_url: string;
  button_text?: string | null;
  button_link?: string | null;
  link_url?: string;
  sort_order?: number | null;
  is_active?: boolean | null;
  display_seconds?: number | null;
  start_date?: string | null;
  end_date?: string | null;
  tenant_id?: string | null;
}

type SideBanner = z.output<typeof homeSideBannersItem>;
type University = z.output<typeof universityAcceptancesItem>;
type Service = z.output<typeof programCategoriesItem>;
type Popup = z.output<typeof popupsItem>;
type NewsItem = z.output<typeof noticePreviewsItem>;
type ListStatus = "loading" | "ready" | "error";

interface HomePopupLayerProps {
  popups: Popup[];
  // 새 버전 안내가 우선이라 대기 중이면 팝업을 열지 않는다.
  versionPending: boolean;
  onClose: (id: string) => void;
  onCloseToday: (id: string) => void;
  onCloseAll: () => void;
}

// 랜딩 콘텐츠(배너/대학/서비스/멘토): Supabase DB fetch 모드 (LANDING_PREVIEW=false).
// true로 되돌리면 ../data/landingPreview 정적 픽스처로 렌더 (로컬 프리뷰 전용 스위치).
// fetch 실패 시 각 섹션은 빈 배열 폴백으로 미렌더 처리, 픽스처 자동 폴백은 없음.
// 공지사항 섹션(company_news/notices)은 이 플래그와 무관하게 항상 DB 연동.
const LANDING_PREVIEW = false;

function listStatus(query: {
  isPending: boolean;
  isError: boolean;
}): ListStatus {
  if (query.isError) return "error";
  return query.isPending ? "loading" : "ready";
}

function preloadImage(src: string | undefined): Promise<string> {
  if (!src) return Promise.resolve("");

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(src);
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

// 동시 노출 상한. 어드민 팝업 관리 guideText("동시 노출: 최대 3개")와 맞춘다.
// sort_order 상위 3장만 후보가 되며, 그 밖의 행은 누구에게도 노출되지 않는다.
const MAX_VISIBLE_POPUPS = 3;

function getHiddenPopupIds(): Record<string, string> {
  try {
    const saved = localStorage.getItem("hiddenPopupIds");
    return saved ? JSON.parse(saved) : {};
  } catch {
    return {};
  }
}

function setHiddenPopupToday(id: string) {
  try {
    const today = bannerTodayYmd();
    const saved = getHiddenPopupIds();
    saved[id] = today;
    localStorage.setItem("hiddenPopupIds", JSON.stringify(saved));
  } catch {
    // localStorage 사용 불가 환경에서는 무시
  }
}

function HomePopupLayer({
  popups,
  versionPending,
  onClose,
  onCloseToday,
  onCloseAll,
}: HomePopupLayerProps) {
  // popups는 fetch 단계에서 이미 상위 MAX_VISIBLE_POPUPS장으로 잘려 들어온다.
  // 여기서 다시 자르지 않는다 — 카드가 닫혀도 대기열에서 다음 장이 올라오지 않는다.
  const visible = popups;
  // 재생 중에는 팝업 층(z-9999)이 영상 창(z-50)을 가리므로 층을 접는다. 닫힘 처리는 하지 않아 영상을 닫으면 그대로 돌아온다.
  const [playing, setPlaying] = useState<Popup | null>(null);
  const playingVideoId = parseYoutubeVideoId(playing?.url ?? undefined);

  function handleOpenChange(next: boolean) {
    if (next) return;
    // ESC/딤 클릭은 화면의 카드를 한꺼번에 전부 닫는다. 카드 안의 X·오늘 하루
    // 보지 않기 버튼만 개별 닫기다.
    onCloseAll();
  }

  // Popup이 `fixed inset-0`으로 뷰포트 전체를 덮으므로(카드가 3장까지 가로로
  // 늘어서고 세로 스크롤도 여기서 담당), 딤 영역 클릭이 Base UI 기준으로는
  // "팝업 안쪽" 클릭이라 outside-press로 잡히지 않는다(실측). 카드 밖을 눌렀을 때만
  // ESC와 같은 전체 닫기를 직접 태운다 — 카드 안(이미지 링크·버튼)은 제외.
  function handleDimClick(e: MouseEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("[data-popup-card]")) return;
    handleOpenChange(false);
  }

  return (
    <>
      <Dialog
        open={visible.length > 0 && !versionPending && !playing}
        onOpenChange={handleOpenChange}
      >
        <DialogPortal>
          {/* 오버레이 색, 블러는 shadcn 기본값 그대로. z-index만 Popup과 맞춘다. */}
          <DialogOverlay className="z-9999" />
          <DialogPrimitive.Popup
            aria-label="공지 팝업"
            className="fixed inset-0 z-9999 outline-none"
            onClick={handleDimClick}
          >
            <ScrollArea className="h-full w-full px-4 py-6">
              <div className="mx-auto flex min-h-full w-full max-w-[92.5rem] items-center justify-center gap-5">
                <div className="flex w-full flex-wrap items-center justify-center gap-5">
                  {visible.map((popup) => {
                    const imageSrc =
                      popup.image_url || popup.mobile_image_url || undefined;
                    const title = popup.title || "팝업";
                    const picture = (
                      <picture>
                        {popup.mobile_image_url && (
                          <source
                            media="(max-width: 48rem)"
                            srcSet={popup.mobile_image_url}
                          />
                        )}
                        <img
                          src={imageSrc}
                          alt={title}
                          className="h-full w-full object-contain"
                        />
                      </picture>
                    );
                    const boxClass =
                      "block aspect-3/4 w-full overflow-hidden bg-white";
                    let content = <div className={boxClass}>{picture}</div>;
                    if (parseYoutubeVideoId(popup.url ?? undefined)) {
                      content = (
                        <button
                          type="button"
                          aria-label={`${title} 영상 재생`}
                          onClick={() => setPlaying(popup)}
                          className={`${boxClass} cursor-pointer`}
                        >
                          {picture}
                        </button>
                      );
                    } else if (popup.url) {
                      content = (
                        <a
                          href={popup.url}
                          target={popup.open_new_window ? "_blank" : "_self"}
                          rel={popup.open_new_window ? "noreferrer" : undefined}
                          className={boxClass}
                        >
                          {picture}
                        </a>
                      );
                    }

                    return (
                      <div
                        key={popup.id}
                        data-popup-card=""
                        className="flex w-[clamp(20rem,28vw,27.5rem)] shrink-0 flex-col overflow-hidden rounded-[1.5rem] bg-white shadow-[0_1.75rem_5.625rem_rgba(0,0,0,0.36)]"
                      >
                        {content}

                        <div className="flex h-[3.875rem] shrink-0 items-center justify-between border-t border-slate-100 bg-white px-5">
                          <button
                            type="button"
                            onClick={() => onCloseToday(popup.id)}
                            className="inline-flex items-center gap-2 text-[0.9375rem] font-bold text-[#0D1B2A]"
                          >
                            <span className="text-[1.375rem] leading-none text-blue-500">
                              ✓
                            </span>
                            오늘 하루 보지않기
                          </button>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onClose(popup.id)}
                              className="text-[0.9375rem] font-bold text-[#111827]"
                            >
                              닫기
                            </button>
                            <button
                              type="button"
                              onClick={() => onClose(popup.id)}
                              className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-300 text-sm font-black text-white"
                              aria-label="팝업 닫기"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </ScrollArea>
          </DialogPrimitive.Popup>
        </DialogPortal>
      </Dialog>
      {playing && playingVideoId && (
        <VideoPlayerDialog
          open
          onOpenChange={(open) => {
            if (!open) setPlaying(null);
          }}
          videoId={playingVideoId}
          title={playing.title || "팝업"}
        />
      )}
    </>
  );
}

export default function Home() {
  const today = bannerTodayYmd();
  const [heroReady, setHeroReady] = useState(false);
  // 닫은 팝업 id. 조회한 상위 3장에서 뺀다.
  const [closedPopupIds, setClosedPopupIds] = useState<string[]>([]);
  // 노출 대상 판정용 소속 기관 목록. 비로그인과 조회 실패는 빈 목록이라 공통 배너만 남는다.
  const {
    ids: matchedTenantIds,
    isGeneralCustomer,
    loaded: tenantsLoaded,
  } = useMatchedTenantIds();
  const bannersQuery = useBanners({ enabled: !LANDING_PREVIEW });
  const servicesQuery = useProgramCategories({ enabled: !LANDING_PREVIEW });
  // 새 버전 확인이 먼저다. 첫 확인이 끝나고 새 버전이 없을 때만 공지 팝업을 요청한다.
  const versionPending = usePendingVersionId(versionChecker) !== null;
  const versionChecked = useFirstCheckDone(versionChecker);
  const popupsQuery = usePopups(today, {
    enabled: versionChecked && !versionPending,
  });
  const sideBannersQuery = useHomeSideBanners(today, {
    enabled: !LANDING_PREVIEW,
  });
  const universitiesQuery = useUniversityAcceptances({
    enabled: !LANDING_PREVIEW,
  });
  const companyNewsQuery = useCompanyNewsPreviews(site.news.maxRows);
  const noticesQuery = useNoticePreviews(site.news.maxRows);

  // 조회 오류는 화면에 보이지 않고 콘솔에만 남긴다(섹션은 빈 배열로 미렌더 처리).
  useQueryErrorLog(bannersQuery.error, "배너 조회 오류:");
  useQueryErrorLog(servicesQuery.error, "서비스 조회 오류:");
  useQueryErrorLog(popupsQuery.error, "팝업 조회 오류:");
  useQueryErrorLog(sideBannersQuery.error, "우측 배너 조회 오류:");
  useQueryErrorLog(universitiesQuery.error, "합격생 대학 조회 오류:");
  useQueryErrorLog(companyNewsQuery.error, "회사소식 조회 오류:");
  useQueryErrorLog(noticesQuery.error, "공지사항 미리보기 조회 오류:");

  const fetchedBanners = useMemo<Banner[]>(
    () =>
      LANDING_PREVIEW
        ? (landingPreview.banners as Banner[])
        : // image_url이 없는 행은 배너로 렌더할 수 없어 걸러낸다, 타입 서술어로
          // 걸러야 남은 Banner[]가 image_url: string(non-null) 계약을 지킨다.
          // HeroSection.MainBanner.id는 string 계약이라(React key 용) bigint PK를
          // 문자열로 맞춘다.
          (bannersQuery.data?.items ?? [])
            .filter((item): item is typeof item & { image_url: string } =>
              Boolean(item.image_url),
            )
            .map((item) => ({ ...item, id: String(item.id) })),
    [bannersQuery.data],
  );
  const fetchedSideBanners = useMemo<SideBanner[]>(
    () =>
      LANDING_PREVIEW
        ? // landingPreview 픽스처의 subtitle/link_url 등은 null 리터럴이라 SideBanner(undefined 허용)와
          // 구조적으로 충분히 겹치지 않는다, 프리뷰 전용 데이터 캐스팅이라 unknown 경유로 좁힌다.
          (landingPreview.sideBanners as unknown as SideBanner[])
        : (sideBannersQuery.data?.items ?? []).filter(
            (item) => item.image_url || item.mobile_image_url,
          ),
    [sideBannersQuery.data],
  );
  // 빈 상태 안내는 조회가 끝난 뒤에만 보여준다(로딩 중 깜빡임 방지). 두 영역은 따로 판정한다.
  const bannersLoaded = LANDING_PREVIEW || !bannersQuery.isPending;
  const sideBannersLoaded = LANDING_PREVIEW || !sideBannersQuery.isPending;
  // 조회 실패 표시(스쿨멘토 홈 영역별 오류 안내용). 위닝은 예전처럼 빈 배열로 숨긴다.
  const bannersFailed = bannersQuery.isError;
  const sideBannersFailed = sideBannersQuery.isError;
  const banners = useMemo(
    () => selectVisibleBanners(fetchedBanners, today, matchedTenantIds),
    [fetchedBanners, today, matchedTenantIds],
  );
  const sideBanners = useMemo(
    () => selectVisibleBanners(fetchedSideBanners, today, matchedTenantIds),
    [fetchedSideBanners, today, matchedTenantIds],
  );
  const universities: University[] = LANDING_PREVIEW
    ? (landingPreview.universities as University[])
    : (universitiesQuery.data?.items ?? []);
  // 공통 카드와 내 기관 카드를 함께 보여준다(배너의 대체 방식과 다르다). 표시 전용이다.
  const services = useMemo<Service[]>(() => {
    const items: Service[] = LANDING_PREVIEW
      ? (landingPreview.services as Service[])
      : (servicesQuery.data?.items ?? []);
    // tenant_ids 가 있으면 그것만 본다. 없으면(옛 응답, 옮기기 전 카드) tenant_id 로 판정한다.
    return items.filter(({ tenant_id, tenant_ids }) => {
      const targets = tenant_ids ?? (tenant_id ? [tenant_id] : null);
      return (
        !targets ||
        targets.some((id) =>
          id === HQ_TARGET_ID
            ? isGeneralCustomer
            : matchedTenantIds.includes(id),
        )
      );
    });
  }, [servicesQuery.data, matchedTenantIds, isGeneralCustomer]);
  // 상위 3장을 먼저 확정한 뒤 "오늘 하루 보지 않기"를 뺀다. 순서를 바꾸면
  // 사용자가 1장 숨긴 날 4번째 행이 올라와 어드민 가이드(최대 3개)와 어긋난다.
  const fetchedPopups = useMemo(() => {
    const hidden = getHiddenPopupIds();
    return (popupsQuery.data?.items ?? [])
      .filter((popup) => popup.image_url || popup.mobile_image_url)
      .slice(0, MAX_VISIBLE_POPUPS)
      .filter((popup) => hidden[popup.id] !== today);
  }, [popupsQuery.data, today]);
  const popups = useMemo(
    () => fetchedPopups.filter((popup) => !closedPopupIds.includes(popup.id)),
    [fetchedPopups, closedPopupIds],
  );
  // 멘토 fetch+정규화는 useHomeMentors로 추출됨(프리미엄 랜딩 섹션 9와 공유) — LANDING_PREVIEW일
  // 때는 기존과 동일하게 정적 픽스처를 쓰고, 아니면 훅이 마운트 시 자체 fetch한다(enabled 가드로
  // LANDING_PREVIEW 중에는 fetch 자체를 건너뛰어 기존 동작과 100% 동일).
  const { mentors: fetchedMentors, status: mentorsStatus } = useHomeMentors({
    enabled: !LANDING_PREVIEW,
  });
  const mentors = LANDING_PREVIEW
    ? (landingPreview.mentors as unknown as NormalizedMentor[])
    : fetchedMentors;
  // 섹션 제목(큰제목/중제목/라벨)은 home_section_copy 행이 정본, 행이 없으면 제목을 렌더하지 않는다.
  const sectionCopy = useHomeSectionCopy();
  const homeColumns = useHomeColumns();
  // 공지사항 섹션(회사소식/공지사항)은 실 서버 조회, 프리뷰 대상 아님.
  const companyNews: NewsItem[] = companyNewsQuery.data?.items ?? [];
  const notices: NewsItem[] = noticesQuery.data?.items ?? [];
  // 목록별 조회 상태. 스쿨멘토 홈만 로딩, 오류를 화면에 보인다(NewsSection statuses).
  const newsStatuses = {
    company: listStatus(companyNewsQuery),
    notices: listStatus(noticesQuery),
  };

  // 페이지 reveal(첫 배너 이미지 + 폰트 준비) — 히어로 첫 진입 렌더 안정용
  const heroRevealedRef = useRef(false);

  useEffect(() => {
    if (heroRevealedRef.current) return undefined;

    let mounted = true;

    async function prepareHero() {
      const fontReady = document.fonts?.ready || Promise.resolve();
      const firstImage = banners[0]?.image_url;
      await Promise.all([preloadImage(firstImage), fontReady]);

      if (mounted) {
        heroRevealedRef.current = true;
        setHeroReady(true);
      }
    }

    prepareHero();

    return () => {
      mounted = false;
    };
  }, [banners]);

  const showMainEmptyNotice =
    site.features.bannerEmptyNotice &&
    bannersLoaded &&
    tenantsLoaded &&
    banners.length === 0;
  const showSideEmptyNotice =
    site.features.bannerEmptyNotice &&
    sideBannersLoaded &&
    tenantsLoaded &&
    sideBanners.length === 0;

  // 스쿨멘토 히어로 슬롯 상태. 조회가 끝나기 전에는 loading, 실패하면 error.
  function slotStatus(loaded: boolean, failed: boolean) {
    if (!loaded || !tenantsLoaded) return "loading" as const;
    return failed ? ("error" as const) : ("ready" as const);
  }

  function closePopup(id: string) {
    setClosedPopupIds((prev) => [...prev, id]);
  }

  function closePopupToday(id: string) {
    setHiddenPopupToday(id);
    closePopup(id);
  }

  function closeAllPopups() {
    setClosedPopupIds(fetchedPopups.map((popup) => popup.id));
  }

  return (
    <>
      <HomePopupLayer
        popups={popups}
        versionPending={versionPending}
        onClose={closePopup}
        onCloseToday={closePopupToday}
        onCloseAll={closeAllPopups}
      />

      <main
        // 스쿨멘토는 영역별 상태를 화면에 보이므로 본문을 숨기지 않는다(W1).
        className={`relative min-h-screen bg-white pt-16 text-[#0D1B2A] transition-opacity duration-500 ${
          heroReady || site.features.b2bMenu ? "opacity-100" : "opacity-0"
        }`}
      >
        <PatentBadge />

        {(site.features.b2bMenu ||
          banners.length > 0 ||
          sideBanners.length > 0 ||
          showMainEmptyNotice ||
          showSideEmptyNotice) && (
          <HeroSection
            {...(site.features.b2bMenu
              ? {
                  syncedSlides: true,
                  mainStatus: slotStatus(bannersLoaded, bannersFailed),
                  sideStatus: slotStatus(sideBannersLoaded, sideBannersFailed),
                }
              : {})}
            showMainEmptyNotice={showMainEmptyNotice}
            showSideEmptyNotice={showSideEmptyNotice}
            // HeroSection.MainBanner.button_link/sort_order는 exactOptionalPropertyTypes
            // 하에서 null도, 명시적 undefined 값도 못 받는 optional 필드(생략만 허용)라
            // 값이 있을 때만 키를 스프레드한다(state 자체는 DB 값 그대로 유지). sort_order는
            // HeroSection이 실제로 읽지 않는 필드라(정렬은 조회 쿼리가 이미 끝냄) 아예 뺀다.
            banners={banners.map(
              ({
                button_link,
                sort_order: _s,
                start_date: _start,
                end_date: _end,
                tenant_id: _tenant,
                ...b
              }) => ({
                ...b,
                ...(button_link ? { button_link } : {}),
              }),
            )}
            sideBanners={sideBanners}
          />
        )}

        {services.length > 0 && (
          <ServicesSection services={services} {...sectionCopy.services} />
        )}

        {!site.features.b2bMenu && universities.length > 0 && (
          <AcceptanceSection
            universities={universities}
            {...sectionCopy.acceptance}
          />
        )}

        {(mentors.length > 0 ||
          (site.features.b2bMenu && mentorsStatus === "error")) && (
          <MentorSection
            mentors={mentors}
            status={mentorsStatus === "error" ? "error" : "ready"}
            {...sectionCopy.mentor}
          />
        )}

        {/* 공지사항 섹션: 실 DB(company_news/notices) 기준 — 0건이어도 항상 렌더, 컬럼별 빈 상태 문구 표시 */}
        <NewsSection
          companyNews={companyNews}
          notices={notices}
          {...(site.features.b2bMenu ? { statuses: newsStatuses } : {})}
        />

        <ColumnNewsSection
          status={homeColumns.status}
          boxes={homeColumns.boxes}
        />
      </main>
    </>
  );
}
