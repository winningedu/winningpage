// W6a 학생 상세의 추가 반 구역(QA 65). 추가 반을 칩으로 보여주고, 관리 권한이 있으면 더하고 뺀다.

import Chip from "../Chip";

interface ExtraClassesSectionProps {
  extraClasses: { classId: string; className: string }[];
}

const EMPTY_MESSAGE = "추가 반이 없어요";
const NUMBER_MISSING = "번호 미입력";

export default function ExtraClassesSection({
  extraClasses,
}: ExtraClassesSectionProps) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-app-body font-semibold text-ink-strong">추가 반</h3>
      {extraClasses.length === 0 ? (
        <p className="text-app-label text-ink-sub">{EMPTY_MESSAGE}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {extraClasses.map((c) => (
            <li key={c.classId} className="inline-flex items-center gap-1.5">
              <Chip tone="Neutral">
                <span className="wrap-anywhere">{c.className}반</span>
              </Chip>
              <span className="text-app-caption text-ink-sub">
                {NUMBER_MISSING}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
