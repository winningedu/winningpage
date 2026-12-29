import type { BodyEntry } from "@/lib/inquiry/copyText";

/** 확정한 작성본의 "최종 본문". */
export default function FinalBodySection({
  entries,
}: {
  entries: BodyEntry[];
}) {
  return (
    <section
      aria-label="최종 본문"
      className="flex flex-col gap-4 rounded-xl border border-border bg-white p-6"
    >
      <h2 className="text-app-card-title font-bold text-ink-strong">
        최종 본문
      </h2>
      <div className="flex select-text flex-col gap-5">
        {entries.map((entry) => (
          <div key={entry.id} className="flex flex-col gap-1">
            <h3 className="text-app-body font-semibold text-ink-strong">
              {entry.heading}
            </h3>
            <p className="whitespace-pre-wrap text-app-body leading-[1.9] text-ink-strong">
              {entry.body}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
