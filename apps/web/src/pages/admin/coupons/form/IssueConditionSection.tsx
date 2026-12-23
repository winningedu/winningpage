import { useId } from "react";
import {
  ISSUE_CONDITION_LABEL,
  ISSUE_CONDITIONS,
} from "@/pages/admin/coupons/copy";
import type {
  AutoCouponForm,
  CouponSectionProps,
} from "@/pages/admin/coupons/types";

// 자동발급 쿠폰의 발행 대상(CPN-03#3).
export default function IssueConditionSection({
  errors,
  form,
  patch,
}: CouponSectionProps<AutoCouponForm>) {
  const id = useId();

  return (
    <fieldset
      className="flex flex-col gap-2"
      aria-describedby={errors.issue_condition ? `${id}-error` : undefined}
    >
      <legend className="mb-2 text-sm font-semibold">
        {ISSUE_CONDITION_LABEL}
      </legend>
      {ISSUE_CONDITIONS.map((condition) => (
        <label
          key={condition.value}
          className="inline-flex min-h-6 items-center gap-2 py-1 text-sm"
        >
          <input
            type="radio"
            name={id}
            className="size-4 accent-primary"
            checked={form.issue_condition === condition.value}
            onChange={() => patch({ issue_condition: condition.value })}
          />
          {condition.label}
        </label>
      ))}
      {errors.issue_condition && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {errors.issue_condition}
        </p>
      )}
    </fieldset>
  );
}
