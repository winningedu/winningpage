// 리포트 보기 목차. 넓은 화면은 오른쪽에 붙는 칸이고 그보다 좁으면 머리글의 '목차' 단추가 같은 목록을 연다.

import { type KeyboardEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ReportHeading } from "@/pages/console/coaching/types";

interface ContentsListProps {
  headings: ReportHeading[];
  activeIndex: number;
  onJump: (index: number) => void;
}

interface ContentsListViewProps extends ContentsListProps {
  /** 오른쪽 목차는 줄 위에 항목을 놓고, 머리글 메뉴는 줄 없이 쓴다. */
  track: boolean;
}

const ITEM =
  "w-full py-1.5 text-left text-app-label outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";
const MENU_ITEM = `${ITEM} rounded-md px-2`;
// 오른쪽 목차는 2px 줄 위에 현재 항목만 남색 조각을 얹는다(승인된 시안).
const RAIL_ITEM = `${ITEM} -ml-0.5 rounded-none border-l-2 pl-3 pr-2`;

function ContentsList({
  headings,
  activeIndex,
  onJump,
  track,
}: ContentsListViewProps) {
  return (
    <ul
      className={`flex flex-col ${track ? "border-l-2 border-line" : "gap-0.5"}`}
    >
      {headings.map((h, i) => (
        <li key={h.key}>
          <button
            type="button"
            aria-current={i === activeIndex ? "true" : undefined}
            onClick={() => onJump(i)}
            className={`${track ? RAIL_ITEM : MENU_ITEM} break-words ${
              i === activeIndex
                ? `font-bold text-primary ${track ? "border-primary" : ""}`
                : `text-ink-sub hover:text-ink-strong ${track ? "border-transparent" : ""}`
            }`}
          >
            {h.text}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** 90rem 이상 화면의 오른쪽 목차(마지막 칸). 본문 스크롤 칸 안에서 위에 붙어 따라온다. */
export function ContentsRail(props: ContentsListProps) {
  return (
    <nav
      aria-label="목차"
      className="sticky top-0 hidden max-h-full min-w-0 self-start overflow-y-auto min-[90rem]:col-start-[-2] min-[90rem]:block"
    >
      <p className="px-2 pb-2 text-app-caption text-ink-sub">목차</p>
      <ContentsList {...props} track />
    </nav>
  );
}

/** 넓지 않은 화면의 머리글 단추. 같은 목록을 펼치고 항목을 누르면 접는다. */
export function ContentsMenu({
  headings,
  activeIndex,
  onJump,
}: ContentsListProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // 메뉴가 열려 있을 때 Esc 는 메뉴만 닫는다. 창까지 닫히지 않게 여기서 멈춘다.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !open) return;
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
    setOpen(false);
    button.current?.focus();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 안쪽 단추와 항목의 키 입력을 받아 Esc 만 가로챈다
    <div className="relative min-[90rem]:hidden" onKeyDown={onKeyDown}>
      <Button
        ref={button}
        type="button"
        variant="outline"
        aria-expanded={open}
        aria-controls="report-contents-menu"
        onClick={() => setOpen((v) => !v)}
      >
        목차
      </Button>
      {open && (
        <nav
          id="report-contents-menu"
          aria-label="목차 메뉴"
          className="absolute right-0 top-full z-10 mt-2 max-h-[60vh] w-64 overflow-y-auto rounded-xl border border-line bg-white p-2 shadow-lg"
        >
          <ContentsList
            track={false}
            headings={headings}
            activeIndex={activeIndex}
            onJump={(i) => {
              onJump(i);
              setOpen(false);
            }}
          />
        </nav>
      )}
    </div>
  );
}
