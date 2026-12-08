// 리포트 보기 목차. 넓은 화면은 오른쪽에 붙는 칸이고 그보다 좁으면 머리글의 '목차' 단추가 같은 목록을 연다.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ReportHeading } from "./types";

interface ContentsListProps {
  headings: ReportHeading[];
  activeIndex: number;
  onJump: (index: number) => void;
}

const ITEM =
  "w-full rounded-md px-2 py-1.5 text-left text-app-label outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50";

function ContentsList({ headings, activeIndex, onJump }: ContentsListProps) {
  return (
    <ul className="flex flex-col gap-0.5">
      {headings.map((h, i) => (
        <li key={h.key}>
          <button
            type="button"
            aria-current={i === activeIndex ? "true" : undefined}
            onClick={() => onJump(i)}
            className={`${ITEM} break-words ${
              i === activeIndex
                ? "font-bold text-primary"
                : "text-ink-sub hover:text-ink-strong"
            }`}
          >
            {h.text}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** 넓은 화면의 오른쪽 목차. 본문 스크롤 칸 안에서 위에 붙어 따라온다. */
export function ContentsRail(props: ContentsListProps) {
  return (
    <nav
      aria-label="목차"
      className="sticky top-0 hidden max-h-full min-w-0 self-start overflow-y-auto xl:col-start-3 xl:block"
    >
      <p className="px-2 pb-2 text-app-caption text-ink-sub">목차</p>
      <ContentsList {...props} />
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
  return (
    <div className="relative xl:hidden">
      <Button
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
