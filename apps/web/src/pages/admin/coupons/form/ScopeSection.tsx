import type { CouponScopeType } from "@winning/shared/coupon/contract.js";
import { useId } from "react";
import { useLoadErrorToast, useScopeOptions } from "@/pages/admin/coupons/api";
import CheckList from "@/pages/admin/coupons/form/CheckList";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

const SCOPE_OPTIONS: { value: CouponScopeType; label: string }[] = [
  { value: "all", label: "모든 상품" },
  { value: "category", label: "특정 카테고리" },
  { value: "product", label: "특정 상품" },
];

const EXCLUDED_OPTIONS = [
  { value: "none", label: "지정 안 함" },
  { value: "pick", label: "상품 지정" },
] as const;

// 쿠폰 적용 범위와 적용 제외 상품(CPN-02#7, #8).
export default function ScopeSection({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  const scope = useId();
  const excluded = useId();
  const options = useScopeOptions(
    form.scope_type !== "all" || form.excluded_mode === "pick",
  );
  useLoadErrorToast(options.error);

  const categories = (options.data?.categories ?? []).map((category) => ({
    id: category.key,
    label: category.name,
  }));
  const products = (options.data?.products ?? []).map((product) => ({
    id: product.id,
    label: `${product.name} (${product.categoryName})`,
  }));

  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">쿠폰 적용 범위</legend>
        <div className="flex flex-wrap items-center gap-6">
          {SCOPE_OPTIONS.map((option) => (
            <label
              key={option.value}
              className="inline-flex min-h-6 items-center gap-2 py-1 text-sm"
            >
              <input
                type="radio"
                name={scope}
                className="size-4 accent-primary"
                checked={form.scope_type === option.value}
                onChange={() => patch({ scope_type: option.value })}
              />
              {option.label}
            </label>
          ))}
        </div>
        {form.scope_type === "category" && (
          <CheckList
            items={categories}
            selected={form.scope_category_keys}
            error={errors.scope_category_keys}
            onChange={(ids) => patch({ scope_category_keys: ids })}
          />
        )}
        {form.scope_type === "product" && (
          <CheckList
            items={products}
            selected={form.scope_product_ids}
            error={errors.scope_product_ids}
            onChange={(ids) => patch({ scope_product_ids: ids })}
          />
        )}
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">적용 제외 상품</legend>
        <div className="flex flex-wrap items-center gap-6">
          {EXCLUDED_OPTIONS.map((option) => (
            <label
              key={option.value}
              className="inline-flex min-h-6 items-center gap-2 py-1 text-sm"
            >
              <input
                type="radio"
                name={excluded}
                className="size-4 accent-primary"
                checked={form.excluded_mode === option.value}
                onChange={() => patch({ excluded_mode: option.value })}
              />
              {option.label}
            </label>
          ))}
        </div>
        {form.excluded_mode === "pick" && (
          <CheckList
            items={products}
            selected={form.excluded_product_ids}
            error={errors.excluded_product_ids}
            onChange={(ids) => patch({ excluded_product_ids: ids })}
          />
        )}
      </fieldset>
    </>
  );
}
