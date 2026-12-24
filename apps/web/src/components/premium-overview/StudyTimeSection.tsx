// 최근 7일 공부시간. 막대 옆에 숫자를 글로도 둔다.

import type { OverviewSheet } from "@winning/shared/premium/overview.js";

type StudyTime = NonNullable<OverviewSheet["studyTime"]>;

const WEEKDAY_LABEL = {
  mon: "월",
  tue: "화",
  wed: "수",
  thu: "목",
  fri: "금",
  sat: "토",
  sun: "일",
} as const;

const hoursLabel = (hours: number): string =>
  `${Math.round(hours * 10) / 10}시간`;

/** 2026-03-02 를 03.02 로. */
const dayLabel = (day: StudyTime["days"][number]): string =>
  `${day.date.slice(5).replace("-", ".")} (${WEEKDAY_LABEL[day.weekday]})`;

function Bars({ studyTime }: { studyTime: StudyTime }) {
  const longest = Math.max(1, ...studyTime.days.map((d) => d.hours));
  return (
    <>
      <ul className="flex flex-col gap-2">
        {studyTime.days.map((day) => (
          <li key={day.date} className="flex items-center gap-3 text-app-label">
            <span className="w-24 text-ink-sub">{dayLabel(day)}</span>
            <span aria-hidden className="h-2 flex-1 rounded bg-surface-muted">
              <span
                className="block h-full rounded bg-primary"
                style={{ width: `${(day.hours / longest) * 100}%` }}
              />
            </span>
            <span className="w-16 text-right text-ink-strong">
              {hoursLabel(day.hours)}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-4 text-app-label text-ink-strong">
        <p>주간 합계 {hoursLabel(studyTime.totalHours)}</p>
        <p>하루 평균 {hoursLabel(studyTime.averageHours)}</p>
        <p>
          {studyTime.metDays === null
            ? "등록한 목표가 없어요"
            : `목표 달성 ${studyTime.metDays}/${studyTime.days.length}일`}
        </p>
      </div>
    </>
  );
}

export default function StudyTimeSection({
  studyTime,
}: {
  studyTime: StudyTime | null;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-line p-6">
      <h2 className="text-app-card-title font-semibold text-ink-strong">
        최근 7일 공부시간
      </h2>
      {studyTime ? (
        <Bars studyTime={studyTime} />
      ) : (
        <p className="text-app-label text-ink-sub">
          학생의 시간대 정보가 없어 공부시간을 계산할 수 없어요
        </p>
      )}
    </section>
  );
}
