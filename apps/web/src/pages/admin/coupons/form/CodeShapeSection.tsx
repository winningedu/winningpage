import { useId } from "react";
import {
  CODE_SHAPE_LABEL,
  CODE_SHAPE_OPTIONS,
} from "@/pages/admin/coupons/copy";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 코드 발행 쿠폰의 코드 모양(CPN-05#1). 둘 중 하나를 고른다.
export default function CodeShapeSection({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  const name = useId();
  const errorId = useId();

  return (
    <fieldset
      className="flex flex-col gap-2"
      aria-describedby={errors.code_shape ? errorId : undefined}
    >
      <legend className="mb-2 text-sm font-semibold">{CODE_SHAPE_LABEL}</legend>
      <div className="flex flex-wrap gap-4">
        {CODE_SHAPE_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="inline-flex min-h-6 items-center gap-2 py-1 text-sm"
          >
            <input
              type="radio"
              name={name}
              className="size-4 accent-primary"
              checked={form.code_shape === option.value}
              onChange={() =>
                patch({
                  code_shape: option.value,
                  // 기관 공용 코드는 처음부터 빈 줄 하나로 연다.
                  ...(option.value === "org" &&
                    form.org_codes.length === 0 && {
                      org_codes: [
                        { tenant_id: "", code: "", max_redemptions: "" },
                      ],
                    }),
                })
              }
            />
            {option.label}
          </label>
        ))}
      </div>
      {errors.code_shape && (
        <p id={errorId} className="text-xs text-destructive">
          {errors.code_shape}
        </p>
      )}
    </fieldset>
  );
}
