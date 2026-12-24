// 정기 리포트 자료 수와 옵션 서비스 신청 현황. 항목 이름과 종류는 자료함 상수를 따른다.

import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import type { OverviewSheet } from "@winning/shared/premium/overview.js";
import { Link } from "react-router";

type Materials = NonNullable<OverviewSheet["materials"]>;

function summaryLabel(
  kind: (typeof PREMIUM_ITEMS)[number]["kind"],
  rounds: Materials["items"][number]["rounds"],
): string {
  const count = rounds.reduce((sum, r) => sum + r.materialCount, 0);
  if (kind === "정기") return `자료 ${count}개`;
  const applied = rounds.some((r) => r.status === "등록");
  return applied ? `신청, 자료 ${count}개` : "신청 없음";
}

export default function ReportSummarySection({
  materials,
  materialsHref,
}: {
  materials: Materials;
  materialsHref?: string | undefined;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line p-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-app-card-title font-semibold text-ink-strong">
          리포트와 옵션 서비스
        </h2>
        {materialsHref && (
          <Link
            to={materialsHref}
            className="text-app-label font-semibold text-ink-strong underline"
          >
            자료함
          </Link>
        )}
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {PREMIUM_ITEMS.map(({ item, name, kind }) => {
          const entry = materials.items.find((i) => i.item === item);
          if (!entry) return null;
          return (
            <li key={item} className="flex min-h-12 items-center gap-4 py-2">
              <span className="flex-1 text-app-body text-ink-strong">
                {name}
              </span>
              <span className="text-app-label font-semibold text-ink-strong">
                {summaryLabel(kind, entry.rounds)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
