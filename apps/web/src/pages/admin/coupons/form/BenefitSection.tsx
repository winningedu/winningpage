import { useId } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { DISCOUNT_TYPE_OPTIONS } from "@/pages/admin/coupons/copy";
import Field from "@/pages/admin/coupons/form/Field";
import ScopeSection from "@/pages/admin/coupons/form/ScopeSection";
import ServiceFields from "@/pages/admin/coupons/form/ServiceFields";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

type NumberKey = "discount_rate" | "discount_amount" | "max_discount_amount";

// 할인 둘에 "서비스 제공"을 더한 셋(CPN-02#4.1). 서비스 제공의 설명 문구는 정해지지 않았다(CPN-Q18).
const BENEFIT_OPTIONS = [
  ...DISCOUNT_TYPE_OPTIONS,
  { value: "service", label: "서비스 제공", description: null },
] as const;

// 혜택 종류별로 고른 카드 안에 펼치는 칸(CPN-02#5).
const CARD_FIELDS: Record<
  (typeof BENEFIT_OPTIONS)[number]["value"],
  { key: NumberKey; label: string; unit: string }[]
> = {
  rate: [
    { key: "discount_rate", label: "할인 비율", unit: "%" },
    { key: "max_discount_amount", label: "최대 할인 금액", unit: "원" },
  ],
  amount: [{ key: "discount_amount", label: "할인 금액", unit: "원" }],
  service: [],
};

// 혜택 설정: 혜택 종류와 할인 크기(CPN-02#4, #5).
export default function BenefitSection({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  const name = useId();
  const stacking = useId();
  const isService = form.discount_type === "service";

  return (
    <>
      {BENEFIT_OPTIONS.map((option) => {
        const selected = form.discount_type === option.value;
        return (
          <div
            key={option.value}
            className={`flex flex-col gap-4 rounded-lg border bg-white p-4 ${
              selected ? "border-primary" : "border-border"
            }`}
          >
            <div className="flex flex-col gap-1">
              <label className="inline-flex min-h-6 items-center gap-2 py-1 text-sm font-semibold">
                <input
                  type="radio"
                  name={name}
                  className="size-4 accent-primary"
                  checked={selected}
                  onChange={() => patch({ discount_type: option.value })}
                />
                {option.label}
              </label>
              {option.description && (
                <p className="text-xs text-muted-foreground">
                  {option.description}
                </p>
              )}
            </div>
            {selected && errors.discount_type && (
              <p className="text-xs text-destructive">{errors.discount_type}</p>
            )}
            {selected && option.value === "service" && (
              <ServiceFields errors={errors} form={form} patch={patch} />
            )}
            {selected &&
              CARD_FIELDS[option.value].map(({ key, label, unit }) => (
                <Field
                  key={key}
                  label={label}
                  unit={unit}
                  type="number"
                  placeholder="0"
                  value={form[key]}
                  error={errors[key]}
                  onChange={(e) =>
                    patch({ [key]: e.target.value.replace(/[^0-9]/g, "") })
                  }
                />
              ))}
          </div>
        );
      })}
      {/* 서비스 제공은 결제에 쓰는 칸을 숨긴다(CPN-02#4). */}
      {!isService && (
        <>
          <Field
            label="최소 주문 금액"
            // 상품 범위의 다른 선택지는 정해지지 않아 저장할 값도 없다(CPN-04#3).
            lead={
              <NativeSelect
                aria-label="최소 주문 금액 상품 범위"
                className="shrink-0"
                defaultValue="all"
              >
                <option value="all">모든 상품</option>
              </NativeSelect>
            }
            unit="원"
            type="number"
            placeholder="0"
            value={form.min_amount}
            onChange={(e) =>
              patch({ min_amount: e.target.value.replace(/[^0-9]/g, "") })
            }
          />
          <ScopeSection errors={errors} form={form} patch={patch} />
          {/* 모든 쿠폰은 단독 사용이다. 함께 사용은 보이기만 하고 고를 수 없다(CPN-02#6). */}
          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex min-h-6 items-center gap-2 py-1 text-sm">
              <input
                type="radio"
                name={stacking}
                className="size-4 accent-primary"
                checked
                readOnly
              />
              단독으로만 사용 가능
            </label>
            <label className="inline-flex min-h-6 items-center gap-2 py-1 text-sm text-muted-foreground">
              <input type="radio" name={stacking} className="size-4" disabled />
              다른 쿠폰과 함께 사용 가능
            </label>
          </div>
        </>
      )}
    </>
  );
}
