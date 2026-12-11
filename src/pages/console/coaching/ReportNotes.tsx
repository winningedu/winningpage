// 리포트 보기 왼쪽 요약 칸. 이름은 작게, 값은 크게, 짝 사이는 가는 선으로 나눈다.

import type { SummaryNote } from "@/pages/console/coaching/types";

interface ReportNotesProps {
  notes: SummaryNote[];
  /** 112rem 이상에서 본문 왼쪽 칸으로 옮긴다. 아니면 어느 폭에서도 본문 위에 둔다. */
  beside: boolean;
}

export default function ReportNotes({ notes, beside }: ReportNotesProps) {
  if (notes.length === 0) return null;
  return (
    <section
      aria-label="요약"
      className={`min-w-0 break-keep border-b border-line pb-3 min-[90rem]:col-span-2 ${
        beside
          ? "min-[112rem]:sticky min-[112rem]:top-0 min-[112rem]:col-span-1 min-[112rem]:col-start-1 min-[112rem]:self-start min-[112rem]:border-b-0 min-[112rem]:pb-0"
          : ""
      }`}
    >
      <dl
        className={`grid grid-cols-2 gap-x-6 sm:flex sm:flex-wrap sm:gap-x-12 ${
          beside
            ? "min-[112rem]:grid min-[112rem]:grid-cols-1 min-[112rem]:gap-x-6"
            : ""
        }`}
      >
        {notes.map((note) => (
          <div
            key={note.label}
            className={`min-w-0 py-2 ${
              beside
                ? "min-[112rem]:border-b min-[112rem]:border-line min-[112rem]:py-3 min-[112rem]:first:pt-0"
                : ""
            }`}
          >
            <dt className="text-app-caption text-ink-sub">{note.label}</dt>
            <dd
              className={
                note.headline
                  ? "break-words text-app-title font-bold text-primary"
                  : "break-words text-app-body text-ink-strong"
              }
            >
              {note.value}
              {note.unit && (
                <span className="ml-1 text-app-label font-medium text-ink-sub">
                  {note.unit}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
