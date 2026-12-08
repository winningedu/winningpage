// 리포트 보기 왼쪽 요약 칸. 이름은 작게, 값은 크게, 짝 사이는 가는 선으로 나눈다.

import type { SummaryNote } from "./types";

interface ReportNotesProps {
  notes: SummaryNote[];
}

export default function ReportNotes({ notes }: ReportNotesProps) {
  if (notes.length === 0) return null;
  return (
    <section
      aria-label="요약"
      className="min-w-0 min-[90rem]:col-span-2 min-[112rem]:col-span-1 min-[112rem]:col-start-1"
    >
      <dl className="grid grid-cols-2 gap-x-6 min-[112rem]:grid-cols-1">
        {notes.map((note) => (
          <div
            key={note.label}
            className="min-w-0 border-b border-line py-3 first:pt-0"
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
                <span className="text-app-label font-medium text-ink-sub">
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
