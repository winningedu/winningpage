import { Check } from "lucide-react";
import { COUPON_REASON_TEXT } from "@/components/checkout/couponRows";
import type { CouponRow } from "@/components/checkout/types";
import { formatKRW } from "@/data/pricingCatalog";

interface CouponListProps {
  coupons: CouponRow[];
  selectedIds: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (id: string) => void;
  onClear: () => void;
}

// 보유 쿠폰 목록. 쿠폰 사유 문구와 소유자 라벨은 주문 확인 화면(ParentCheckout)과 같다.
export default function CouponList({
  coupons,
  selectedIds,
  disabled,
  onToggle,
  onClear,
}: CouponListProps) {
  return (
    <>
      <p className="mb-2 mt-5 text-[0.875rem] font-normal leading-5 text-ink">
        보유 쿠폰 {coupons.length}장
      </p>
      <div className="space-y-2">
        {coupons.map((c) => {
          const eligible = c.eligible;
          const isSelected = selectedIds.has(c.id);
          // 소유자 구분(신규), fn_usable_coupons/fn_coupon_by_code 가 돌려주는
          // owner_is_student 를 그대로 라벨링한다. auto 발급(둘 다 아님)은 null.
          const ownerLabel =
            c.ownerIsStudent === true
              ? "학생 쿠폰"
              : c.ownerIsStudent === false
                ? "학부모 쿠폰"
                : null;
          const reasonText =
            !eligible && c.reason ? COUPON_REASON_TEXT[c.reason] : undefined;
          return (
            <button
              type="button"
              key={c.id}
              disabled={!eligible || disabled}
              onClick={() => onToggle(c.id)}
              className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition ${
                isSelected ? "border-primary bg-surface-info" : "border-line"
              } ${eligible ? "" : "opacity-45"}`}
            >
              <span
                className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition ${
                  isSelected
                    ? "border-primary bg-primary"
                    : "border-line bg-white"
                }`}
              >
                {isSelected && (
                  <Check size={12} strokeWidth={3.5} className="text-white" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="block truncate text-[0.75rem] font-medium leading-5 text-ink sm:text-[0.875rem]">
                    {c.title}
                  </span>
                  {ownerLabel && (
                    <span className="shrink-0 rounded-full bg-surface-card px-1.5 py-0.5 text-[0.625rem] font-medium leading-none text-ink-sub">
                      {ownerLabel}
                    </span>
                  )}
                </span>
                {c.validUntil && (
                  <span className="block text-[0.75rem] font-normal leading-[1.4] text-ink-sub">
                    {String(c.validUntil).replace(/-/g, ".")}까지
                  </span>
                )}
                {reasonText && (
                  <span className="block text-[0.75rem] font-normal leading-[1.4] text-ink-sub">
                    {reasonText}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-[0.75rem] font-medium leading-5 text-primary sm:text-[0.875rem]">
                -{formatKRW(c.discount)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-2 text-right">
        <button
          type="button"
          disabled={disabled}
          onClick={onClear}
          className="text-[0.875rem] font-normal leading-5 text-ink underline underline-offset-4 transition hover:brightness-90"
        >
          쿠폰 사용 안함
        </button>
      </div>
    </>
  );
}
