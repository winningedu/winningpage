import type { Page1 } from "@winning/core/diagnosis-v3/types.js";
import CopyText from "@/components/renewal/report/v3/parts/CopyText";
import { REPORT_LABELS as L } from "@/components/renewal/report/v3/parts/labels";
import RadarChart7 from "@/components/renewal/report/v3/parts/RadarChart7";
import ReportCard from "@/components/renewal/report/v3/parts/ReportCard";
import ReportSheet from "@/components/renewal/report/v3/parts/ReportSheet";
import SectionHeader from "@/components/renewal/report/v3/parts/SectionHeader";

interface Page01SummaryProps {
  page: Page1;
  tocTitle: string;
}

const PAGE = 1;

/** 1p summary, 22 r9-r27. */
export default function Page01Summary({ page, tocTitle }: Page01SummaryProps) {
  const { profile } = page;
  const { period } = profile;
  const row = (label: string, value: string) => (
    <div key={label} className="contents">
      <dt className="text-ink-sub">{label}</dt>
      <dd>
        <CopyText text={value} />
      </dd>
    </div>
  );

  return (
    <ReportSheet page={PAGE}>
      <SectionHeader
        page={PAGE}
        tocTitle={tocTitle}
        title={page.title}
        lead={page.lead}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* 22 r12-r18 */}
        <ReportCard title={L.profile}>
          <dl className="grid grid-cols-[6rem_1fr] gap-y-2">
            <dt className="text-ink-sub">{L.profileGradeSchool}</dt>
            <dd>
              <span>
                <CopyText text={profile.grade} />
              </span>
              {L.joiner}
              <span>
                <CopyText text={profile.school} />
              </span>
            </dd>
            {row(L.profileTarget, profile.target)}
            {row(L.profileGpa, profile.gpa)}
            {row(L.profileTrend, profile.trend)}
            {/* 22 r16: the layout joins the three plan.due dates */}
            <dt className="text-ink-sub">{L.profilePeriod}</dt>
            <dd>
              <span>
                <CopyText
                  text={`${period.from} ~ ${period.to} ${L.periodWeeks}`}
                />
              </span>
              {L.joiner}
              <span>
                <CopyText text={`${L.redx} ${period.redx}`} />
              </span>
            </dd>
            {row(L.profileTemperament, profile.temperament)}
            {row(L.profileReliability, profile.reliability)}
          </dl>
        </ReportCard>
        {/* 22 r19 */}
        <ReportCard
          title={L.cycleRadar}
          meta={`${L.total} ${page.radar.total}${L.points}`}
        >
          <RadarChart7 axes={page.radar.stages} target={page.radar.target} />
          <p className="text-right text-xs text-ink-sub">
            {L.targetLegend} {page.radar.target}
            {L.points}
          </p>
        </ReportCard>
      </div>
      {/* 22 r20-r22 */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <ReportCard title={page.kpi1.label}>
          <p className="text-xl font-bold">
            <CopyText text={page.kpi1.area.label} /> {page.kpi1.area.score}
            {L.points}
          </p>
          <p className="text-ink-sub">
            <CopyText text={page.kpi1.subtitle} />
          </p>
        </ReportCard>
        <ReportCard title={page.kpi2.label}>
          <p className="text-xl font-bold">
            <span>{page.kpi2.total}</span>
            {L.points}
          </p>
          <p className="text-ink-sub">
            <CopyText text={page.kpi2.sub} />
          </p>
        </ReportCard>
        <ReportCard title={page.kpi3.label}>
          <p className="text-xl font-bold">
            <CopyText text={page.kpi3.area.label} /> {page.kpi3.area.score}
            {L.points}
          </p>
          <p className="text-ink-sub">
            <CopyText text={page.kpi3.sub} />
          </p>
        </ReportCard>
      </div>
      {/* 22 r10, absent when SIMPLE */}
      {page.typeSummary && (
        <section className="rounded-xl bg-surface-card p-4 text-sm">
          <h3 className="font-bold">
            {L.studentType}
            {L.joiner}
            <CopyText text={page.typeSummary.name} />
          </h3>
          <p className="mt-1">
            <CopyText text={page.typeSummary.body} />
          </p>
        </section>
      )}
      {/* 22 r23-r26 */}
      <ReportCard title={L.traits}>
        <p className="text-ink-sub">
          <CopyText text={page.traitIntro} />
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {page.traits.map((trait) => (
            <section key={trait.heading} className="flex flex-col gap-1">
              <h4 className="font-semibold">
                <CopyText text={trait.heading} />
              </h4>
              <p className="text-ink">
                <CopyText text={trait.body} />
              </p>
            </section>
          ))}
        </div>
      </ReportCard>
      {/* 22 r27 */}
      <section className="flex flex-col gap-2 rounded-xl bg-navy-ink p-6 text-white sm:flex-row sm:gap-6">
        <h3 className="text-sm sm:w-24 sm:shrink-0">
          <CopyText text={page.one.title} />
        </h3>
        <ul className="flex flex-col gap-1 text-base font-semibold">
          {page.one.actions.map((action) => (
            <li key={action}>
              <CopyText text={action} />
            </li>
          ))}
        </ul>
      </section>
    </ReportSheet>
  );
}
