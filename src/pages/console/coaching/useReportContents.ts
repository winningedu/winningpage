// 리포트 본문이 그린 제목을 읽어 목차를 만든다. 본문은 학생 화면 컴포넌트가 그리므로 그 DOM 에서 제목을 찾는다.
// 스크롤로 들어온 제목은 현재 위치로 표시하고, 항목을 누르면 본문 스크롤 칸을 그 제목으로 옮기고 초점을 준다.

import { type RefObject, useCallback, useEffect, useState } from "react";
import type { ReportHeading } from "./types";

// 본문 칸 위쪽 20% 구역에 들어온 제목이 현재 위치다. IntersectionObserver rootMargin 은 px 과 % 만 받는다.
const ACTIVE_ZONE_MARGIN = "0px 0px -80% 0px";

function scanHeadings(body: HTMLElement): ReportHeading[] {
  const seen = new Map<string, number>();
  return Array.from(body.querySelectorAll<HTMLElement>("h1, h2, h3")).flatMap(
    (el) => {
      const text = el.textContent?.trim() ?? "";
      if (text === "" || el.closest('[aria-hidden="true"], [hidden]'))
        return [];
      const nth = seen.get(text) ?? 0;
      seen.set(text, nth + 1);
      return [{ key: `${text}#${nth}`, text, el }];
    },
  );
}

function sameHeadings(a: ReportHeading[], b: ReportHeading[]) {
  return (
    a.length === b.length &&
    a.every((h, i) => h.el === b[i]?.el && h.text === b[i]?.text)
  );
}

export function useReportContents(
  body: HTMLElement | null,
  scrollerRef: RefObject<HTMLElement | null>,
) {
  const [headings, setHeadings] = useState<ReportHeading[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!body) return undefined;
    const scan = () => {
      const next = scanHeadings(body);
      setHeadings((prev) => {
        if (sameHeadings(prev, next)) return prev;
        setActiveIndex(0);
        return next;
      });
    };
    scan();
    const mutations = new MutationObserver(scan);
    mutations.observe(body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => mutations.disconnect();
  }, [body]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = headings.findIndex((h) => h.el === entry.target);
          if (index < 0) continue;
          if (entry.isIntersecting) setActiveIndex(index);
          // 구역 아래로 내려간 제목은 위로 스크롤하며 벗어난 것이라 바로 앞 제목이 현재 위치다.
          else if (entry.boundingClientRect.top > (entry.rootBounds?.top ?? 0))
            setActiveIndex(Math.max(index - 1, 0));
        }
      },
      { root: scrollerRef.current, rootMargin: ACTIVE_ZONE_MARGIN },
    );
    for (const h of headings) observer.observe(h.el);
    return () => observer.disconnect();
  }, [headings, scrollerRef]);

  const jump = useCallback(
    (index: number) => {
      const heading = headings[index];
      const scroller = scrollerRef.current;
      if (!heading) return;
      if (scroller) {
        const gap = Number.parseFloat(getComputedStyle(scroller).fontSize);
        const top =
          heading.el.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop -
          gap;
        scroller.scrollTo({
          top,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "auto"
            : "smooth",
        });
      }
      heading.el.tabIndex = -1;
      heading.el.focus({ preventScroll: true });
      setActiveIndex(index);
    },
    [headings, scrollerRef],
  );

  return { headings, activeIndex, jump };
}
