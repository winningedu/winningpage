import { useId } from "react";
import { TARGET_LABEL, TARGET_OPTIONS } from "@/pages/admin/coupons/copy";
import CustomerPicker from "@/pages/admin/coupons/form/CustomerPicker";
import GroupPicker from "@/pages/admin/coupons/form/GroupPicker";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 지정 발행 쿠폰의 발행 대상(CPN-02#3).
export default function TargetSection(props: CouponSectionProps) {
  const { errors, form, patch } = props;
  const name = useId();
  const errorId = useId();

  return (
    <fieldset
      className="flex flex-col gap-2"
      aria-describedby={errors.target_type ? errorId : undefined}
    >
      <legend className="mb-2 text-sm font-semibold">{TARGET_LABEL}</legend>
      <div className="flex flex-wrap gap-4">
        {TARGET_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="inline-flex min-h-6 items-center gap-2 py-1 text-sm"
          >
            <input
              type="radio"
              name={name}
              className="size-4 accent-primary"
              checked={form.target_type === option.value}
              onChange={() => patch({ target_type: option.value })}
            />
            {option.label}
          </label>
        ))}
      </div>
      {errors.target_type && (
        <p id={errorId} className="text-xs text-destructive">
          {errors.target_type}
        </p>
      )}
      {form.target_type === "group" && <GroupPicker {...props} />}
      {form.target_type === "customer" && <CustomerPicker {...props} />}
    </fieldset>
  );
}
