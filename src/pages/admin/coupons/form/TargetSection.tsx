import { useId } from "react";
import { TARGET_LABEL, TARGET_OPTIONS } from "@/pages/admin/coupons/copy";
import CustomerPicker from "@/pages/admin/coupons/form/CustomerPicker";
import GroupPicker from "@/pages/admin/coupons/form/GroupPicker";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 지정 발행 쿠폰의 발행 대상(CPN-02#3).
export default function TargetSection(props: CouponSectionProps) {
  const { form, patch } = props;
  const name = useId();

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">{TARGET_LABEL}</legend>
      <div className="flex gap-4">
        {TARGET_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="inline-flex items-center gap-2 text-sm"
          >
            <input
              type="radio"
              name={name}
              className="accent-primary"
              checked={form.target_type === option.value}
              onChange={() => patch({ target_type: option.value })}
            />
            {option.label}
          </label>
        ))}
      </div>
      {form.target_type === "group" && <GroupPicker {...props} />}
      {form.target_type === "customer" && <CustomerPicker {...props} />}
    </fieldset>
  );
}
