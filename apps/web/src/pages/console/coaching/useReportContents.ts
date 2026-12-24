// 리포트 본문이 그린 제목을 읽어 목차를 만든다. 본문은 학생 화면 컴포넌트가 그리므로 그 DOM 에서 제목을 찾는다.
// 스크롤로 들어온 제목은 현재 위치로 표시하고, 항목을 누르면 본문 스크롤 칸을 그 제목으로 옮기고 초점을 준다.

import { type RefObject, useCallback, useEffect, useState } from "react";
import type { ReportHeading } from "@/pages/console/coaching/types";

interface ActiveInput {
  /** 제목마다 화면 위에서 잰 위쪽 위치. */
  tops: number[];
  scrollerTop: number;
  scrollerBottom: number;
  /** 줄이 스크롤 칸 위에서 얼마나 내려와 있는지(px). */
  line: number;
  /** 조금이라도 내려왔고 맨 끝에 닿았을 때만 참이다. */
  atBottom: boolean;
}

// 현재 위치를 가르는 줄은 스크롤 칸 위에서 6rem 아래다.
const ACTIVE_LINE_REM = 6;

/** 현재 위치는 늘 하나다. 줄을 지난 마지막 제목이고, 끝에 닿았으면 보이는 마지막 제목이 이긴다. */
export function pickActiveIndex({
  tops,
  scrollerTop,
  scrollerBottom,
  line,
  atBottom,
}: ActiveInput): number {
  const limit = atBottom ? scrollerBottom : scrollerTop + line;
  let active = 0;
  tops.forEach((top, i) => {
    if (atBottom ? top < limit : top <= limit) active = i;
  });
  return active;
}

// 학생 문서의 표지와 직접 적은 목차는 목차의 목차가 되므로 거른다. 긴 글은 제목이 아니라 문장이다.
const SECTION_HEADINGS = "h2, h3";
const HIDDEN_AREAS = '[aria-hidden="true"], [hidden]';
const SKIPPED_AREAS = `${HIDDEN_AREAS}, nav, [aria-label$="표지"]`;
const MAX_HEADING_LENGTH = 30;

// 학습진단 문서는 목차(nav)를 직접 인쇄한다. 항목이 있으면 그 항목이 목차이고, 항목마다 쪽 머리에 다시 적힌 같은 이름이 이동 목표다.
const OWN_TOC = 'nav[aria-label="목차"]';

function scanOwnToc(body: HTMLElement, toc: Element): ReportHeading[] {
  const names = Array.from(toc.querySelectorAll("li")).map(
    (li) => li.querySelector("span:last-child")?.textContent?.trim() ?? "",
  );
  const leaves = Array.from(body.querySelectorAll<HTMLElement>("*")).filter(
    (el) =>
      el.childElementCount === 0 &&
      !toc.contains(el) &&
      !el.closest(HIDDEN_AREAS),
  );
  // 요약 쪽 카드 제목처럼 쪽 머리보다 앞에 같은 이름이 있을 수 있어, 항목은 앞 항목의 목표 뒤에서만 찾는다.
  const seen = new Set<string>();
  let previous = null as HTMLElement | null;
  const found: ReportHeading[] = [];
  for (const name of names) {
    if (name === "" || seen.has(name)) continue;
    const after = previous;
    const el = leaves.find(
      (leaf) =>
        leaf.textContent?.trim() === name &&
        (after === null ||
          Boolean(
            after.compareDocumentPosition(leaf) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          )),
    );
    if (!el) continue;
    seen.add(name);
    previous = el;
    found.push({ key: name, text: name, el });
  }
  return found;
}

export function scanHeadings(body: HTMLElement): ReportHeading[] {
  const toc = body.querySelector(OWN_TOC);
  const own = toc ? scanOwnToc(body, toc) : [];
  if (own.length > 0) return own;
  const seen = new Set<string>();
  return Array.from(
    body.querySelectorAll<HTMLElement>(SECTION_HEADINGS),
  ).flatMap((el) => {
    const text = el.textContent?.trim() ?? "";
    if (
      text === "" ||
      text === "목차" ||
      text.length > MAX_HEADING_LENGTH ||
      seen.has(text) ||
      el.closest(SKIPPED_AREAS)
    )
      return [];
    seen.add(text);
    return [{ key: text, text, el }];
  });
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
    const scroller = scrollerRef.current;
    if (!scroller || headings.length === 0) return undefined;
    const update = () => {
      const rect = scroller.getBoundingClientRect();
      const rem = Number.parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      );
      setActiveIndex(
        pickActiveIndex({
          tops: headings.map((h) => h.el.getBoundingClientRect().top),
          scrollerTop: rect.top,
          scrollerBottom: rect.bottom,
          line: ACTIVE_LINE_REM * rem,
          atBottom:
            scroller.scrollTop > 0 &&
            scroller.scrollTop + scroller.clientHeight >=
              scroller.scrollHeight - 1,
        }),
      );
    };
    scroller.addEventListener("scroll", update, { passive: true });
    return () => scroller.removeEventListener("scroll", update);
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
