import { PRICE_LABELS } from "@/components/pricing/price";
import type { PackageGroup } from "@/components/pricing/types";
import { formatKRW } from "@/data/pricingCatalog";

interface PackageBreakdownProps {
  packages: PackageGroup[];
  isError?: boolean;
}

/** 결제 전 패키지 구성 표시(PRD-04#5, 이용약관 제33조의2 ③) */
export default function PackageBreakdown({
  packages,
  isError = false,
}: PackageBreakdownProps) {
  if (isError) {
    return (
      <p
        aria-live="polite"
        className="mb-3 text-[0.75rem] font-medium leading-[1.4] text-error"
      >
        패키지 구성을 불러오지 못했어요.
      </p>
    );
  }
  return packages.map((group) => (
    <div
      key={group.productId}
      className="mb-3 rounded-xl bg-surface-04 px-4 py-3 text-[0.875rem] leading-relaxed text-ink"
    >
      <p className="text-ink-sub">{group.name} 구성</p>
      <ul className="mt-1">
        {group.components.map((component) => (
          <li key={component.label} className="flex justify-between gap-3">
            <span>
              {component.label} {component.quantity}
            </span>
            <span>개별 정가 {formatKRW(component.listPrice)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-2 border-t border-line pt-2">
        <div className="flex justify-between gap-3">
          <dt>개별 정가 합계</dt>
          <dd className="font-medium">{formatKRW(group.componentTotal)}</dd>
        </div>
        {group.bundleDiscount > 0 && (
          <div className="flex justify-between gap-3">
            <dt>{PRICE_LABELS.bundleDiscount}</dt>
            <dd className="text-primary">-{formatKRW(group.bundleDiscount)}</dd>
          </div>
        )}
      </dl>
    </div>
  ));
}
