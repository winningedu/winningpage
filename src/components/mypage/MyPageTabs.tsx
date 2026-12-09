import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";

// 마이페이지 탭바(Figma 3762:18713 학생/멘토, 3762:20390 학부모).
// 탭 상태는 URL 쿼리 `?tab=`로 관리한다(MyPage.jsx) — 새로고침·공유 링크에서도
// 활성 탭이 유지되고, 뒤로가기로 이전 탭으로 돌아갈 수 있다.
interface MyPageTab {
  key: string;
  label: string;
  badges?: Array<{ label: string; count: number }>;
}

interface MyPageTabsProps {
  tabs: MyPageTab[];
  activeTab: string;
}

export default function MyPageTabs({ tabs, activeTab }: MyPageTabsProps) {
  const [searchParams] = useSearchParams();
  const navRef = useRef<HTMLElement>(null);
  const activeLinkRef = useRef<HTMLAnchorElement>(null);

  // 탭 폭이 바뀌는 입력(라벨, 배지)을 한 키로 묶는다. 배지는 마운트 뒤에 로드된다.
  const layoutKey = tabs
    .map(
      (tab) =>
        `${tab.key}:${tab.label}:${(tab.badges || []).map((b) => `${b.label}${b.count}`).join(",")}`,
    )
    .join("|");

  // 활성 탭이 가려져 있으면 탭 줄만 가로로 스크롤한다. scrollIntoView 는
  // 페이지 세로 스크롤까지 움직일 수 있어 scrollLeft 를 직접 맞춘다.
  // nav 가 positioned 가 아니라 offsetLeft 는 body 기준이다. rect 로 nav 기준 위치를 구한다.
  // nav 자체 크기가 바뀌는 경우(회전, 웹폰트 늦은 로드)는 ResizeObserver 로 다시 맞춘다.
  // biome-ignore lint/correctness/useExhaustiveDependencies: activeTab 과 탭 폭(layoutKey)이 바뀔 때마다 다시 맞춘다
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const center = () => {
      const link = activeLinkRef.current;
      if (!link) return;
      const linkRect = link.getBoundingClientRect();
      const navRect = nav.getBoundingClientRect();
      const target =
        nav.scrollLeft +
        (linkRect.left - navRect.left) -
        (nav.clientWidth - linkRect.width) / 2;
      nav.scrollLeft = Math.min(
        Math.max(0, nav.scrollWidth - nav.clientWidth),
        Math.max(0, target),
      );
    };
    center();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(center);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [activeTab, layoutKey]);

  return (
    <nav
      ref={navRef}
      className="mt-16 flex overflow-x-auto border-b border-line"
    >
      {tabs.map((tab) => {
        const isActive = tab.key === activeTab;
        const params = new URLSearchParams(searchParams);
        params.set("tab", tab.key);

        return (
          <Link
            key={tab.key}
            ref={isActive ? activeLinkRef : undefined}
            to={{ search: `?${params.toString()}` }}
            replace
            aria-current={isActive ? "page" : undefined}
            className={`shrink-0 whitespace-nowrap border-b-[0.1875rem] p-3 text-[1.125rem] sm:p-6 sm:text-[1.5rem] leading-[1.3] tracking-[-0.02em] transition-colors ${
              isActive
                ? "border-primary font-semibold text-primary"
                : "border-transparent font-medium text-line hover:text-ink"
            }`}
          >
            <span className="flex items-center gap-2">
              {tab.label}
              {/* 대기 건수 배지 — 확정 디자인 3967:3944 의 "결제 요청 1"·"환불 요청 1".
                  실측: 높이 32, radius 8, 배경 #fff3d1, 글자 #af9364(gold).
                  0건이면 렌더하지 않는다(빈 배지가 붙으면 탭 폭만 흔들린다). */}
              {(tab.badges || [])
                .filter((badge) => badge.count > 0)
                .map((badge) => (
                  <span
                    key={badge.label}
                    className="inline-flex h-8 shrink-0 items-center rounded-lg bg-performance-tag px-3 text-[0.875rem] font-semibold text-gold"
                  >
                    {badge.label} {badge.count}
                  </span>
                ))}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
