import { PRICE_LABELS } from "@/components/pricing/price";
import { formatKRW } from "@/data/pricingCatalog";
import { cn } from "@/lib/utils";

interface PriceSummaryProps {
  listTotal: number;
  productDiscount: number;
  /** productDiscount 가운데 패키지 상품의 몫 */
  packageDiscount?: number;
  couponDiscount?: number;
  /** 화면이 정한 최종 값(서버 값이 있으면 그 값) */
  total: number;
  className?: string;
}

/** 세로 금액 요약. 0원 할인 줄은 감추고, 할인이 없으면 총액만 보인다. */
export default function PriceSummary({
  listTotal,
  productDiscount,
  packageDiscount = 0,
  couponDiscount = 0,
  total,
  className,
}: PriceSummaryProps) {
  const fromPackage = Math.min(packageDiscount, productDiscount);
  const discounts = [
    { label: PRICE_LABELS.packageDiscount, amount: fromPackage },
    {
      label: PRICE_LABELS.productDiscount,
      amount: productDiscount - fromPackage,
    },
    { label: PRICE_LABELS.coupon, amount: couponDiscount },
  ].filter((row) => row.amount > 0);

  return (
    <dl
      className={cn(
        "space-y-3 text-[0.875rem] font-medium leading-5 text-ink",
        className,
      )}
    >
      {discounts.length > 0 && (
        <div className="flex justify-between gap-3">
          <dt>{PRICE_LABELS.listTotal}</dt>
          <dd className="min-w-0 break-keep">{formatKRW(listTotal)}</dd>
        </div>
      )}
      {discounts.map((row) => (
        <div key={row.label} className="flex justify-between gap-3">
          <dt>{row.label}</dt>
          <dd className="min-w-0 break-keep text-primary">
            -{formatKRW(row.amount)}
          </dd>
        </div>
      ))}
      <div className="flex justify-between gap-3 border-t border-line pt-3 text-[1rem] font-semibold leading-[1.4]">
        <dt>{PRICE_LABELS.total}</dt>
        <dd className="min-w-0 break-keep">{formatKRW(total)}</dd>
      </div>
    </dl>
  );
}
