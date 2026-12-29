import type { ReactNode } from "react";

/** 심화탐구 리포트의 제목 있는 흰 칸. */
export default function ReportSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 rounded-xl border border-border bg-white p-6"
    >
      <h2 id={id} className="text-app-card-title font-bold text-ink-strong">
        {title}
      </h2>
      {children}
    </section>
  );
}
