import { useId } from "react";
import { Input } from "@/components/ui/input";
import {
  INPUT_CLASS,
  USE_LIMIT_LABEL,
  USE_LIMIT_OPTIONS,
} from "@/pages/admin/coupons/copy";
import type {
  AutoCouponForm,
  CouponSectionProps,
} from "@/pages/admin/coupons/types";

// 사용 횟수(CPN-03#8).
export default function UseLimitSection({
  errors,
  form,
  patch,
}: CouponSectionProps<AutoCouponForm>) {
  const name = useId();

  return (
    <fieldset
      className="flex flex-col gap-2"
      aria-describedby={errors.use_limit ? `${name}-error` : undefined}
    >
      <legend className="mb-2 text-sm font-semibold">{USE_LIMIT_LABEL}</legend>
      <div className="flex flex-wrap gap-4">
        {USE_LIMIT_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="inline-flex min-h-6 items-center gap-2 py-1 text-sm"
          >
            <input
              type="radio"
              name={name}
              className="size-4 accent-primary"
              checked={form.use_limit === option.value}
              onChange={() => patch({ use_limit: option.value })}
            />
            {option.label}
          </label>
        ))}
      </div>
      {form.use_limit === "limit" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          동일한 쿠폰을 최대
          <Input
            aria-label="최대 사용 횟수"
            className={`${INPUT_CLASS} w-24 bg-white`}
            inputMode="numeric"
            placeholder="1"
            value={form.use_count}
            onChange={(e) =>
              patch({ use_count: e.target.value.replace(/[^0-9]/g, "") })
            }
          />
          회 까지 사용 가능
        </div>
      )}
      {errors.use_limit && (
        <p id={`${name}-error`} className="text-xs text-destructive">
          {errors.use_limit}
        </p>
      )}
    </fieldset>
  );
}
