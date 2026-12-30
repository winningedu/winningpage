// 설계 리포트와 결과 리포트를 고르는 선택 막대. 없는 쪽은 '없음'을 붙여 끈다.

import type { ReportHalf } from "@winning/shared/console/coaching/report.js";
import type { KeyboardEvent } from "react";

interface ReportTabsProps {
  active: ReportHalf;
  hasDesign: boolean;
  hasResult: boolean;
  onChange: (half: ReportHalf) => void;
}

interface TabSpec {
  half: ReportHalf;
  label: string;
  present: boolean;
}

const TAB_BASE =
  "whitespace-nowrap px-4 py-2 text-app-label font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50";

export default function ReportTabs({
  active,
  hasDesign,
  hasResult,
  onChange,
}: ReportTabsProps) {
  const tabs: TabSpec[] = [
    { half: "design", label: "설계 리포트", present: hasDesign },
    { half: "result", label: "결과 리포트", present: hasResult },
  ];

  // 둘 중 하나만 고를 수 있으므로 좌우 화살표는 다른 쪽으로 옮긴다.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const other = tabs.find((t) => t.half !== active);
    if (other?.present) onChange(other.half);
  };

  return (
    <div
      role="tablist"
      aria-label="리포트 종류"
      onKeyDown={onKeyDown}
      className="inline-flex overflow-hidden rounded-[0.625rem] border border-line"
    >
      {tabs.map(({ half, label, present }) => {
        const selected = half === active;
        return (
          <button
            key={half}
            type="button"
            role="tab"
            id={`report-tab-${half}`}
            aria-selected={selected}
            aria-controls="report-panel"
            tabIndex={selected ? 0 : -1}
            disabled={!present}
            onClick={() => onChange(half)}
            className={`${TAB_BASE} ${
              selected
                ? "bg-primary text-white"
                : "bg-white text-ink-strong hover:bg-surface-muted disabled:text-ink-sub disabled:hover:bg-white"
            }`}
          >
            {present ? label : `${label} 없음`}
          </button>
        );
      })}
    </div>
  );
}
