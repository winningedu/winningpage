import { useId } from "react";
import { Input } from "@/components/ui/input";
import {
  EXPIRY_LABEL,
  EXPIRY_OPTIONS,
  INPUT_CLASS,
} from "@/pages/admin/coupons/copy";
import type {
  AutoCouponForm,
  CouponForm,
  CouponSectionProps,
} from "@/pages/admin/coupons/types";

// 자동발급 폼만 옛 설정을 남길 수 있어 두 칸은 일반 폼에 없다.
interface ExpiryForm extends CouponForm {
  has_legacy_expiry?: boolean;
  issue_condition?: AutoCouponForm["issue_condition"];
}

// 사용 기한(CPN-03#7). 정해진 날짜가 아니라 받은 고객마다 발급일부터 센다.
export default function ExpirySection({
  errors,
  form,
  patch,
}: CouponSectionProps<ExpiryForm>) {
  const id = useId();
  const canKeepLegacy =
    form.has_legacy_expiry && form.issue_condition === "signup";
  const options = EXPIRY_OPTIONS.filter(
    (option) => option.value !== "legacy" || canKeepLegacy,
  );

  return (
    <fieldset
      className="flex flex-col gap-2"
      aria-describedby={errors.expiry ? `${id}-error` : undefined}
    >
      <legend className="mb-2 text-sm font-semibold">{EXPIRY_LABEL}</legend>
      {options.map((option) => {
        const selected = form.expiry === option.value;
        const descriptionId = `${id}-${option.value}`;
        return (
          <div
            key={option.value}
            className={`flex flex-col gap-3 rounded-lg border bg-white p-4 ${
              selected ? "border-primary" : "border-border"
            }`}
          >
            <div className="flex flex-col gap-1">
              <label className="inline-flex min-h-6 items-center gap-2 py-1 text-sm font-semibold">
                <input
                  type="radio"
                  name={id}
                  className="size-4 accent-primary"
                  checked={selected}
                  aria-describedby={
                    option.description ? descriptionId : undefined
                  }
                  onChange={() => patch({ expiry: option.value })}
                />
                {option.label}
              </label>
              {option.description && (
                <p id={descriptionId} className="text-xs text-muted-foreground">
                  {option.description}
                </p>
              )}
            </div>
            {selected && option.value === "days" && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                고객이 쿠폰을 발급받은 날부터
                <Input
                  aria-label="사용 기한 일수"
                  className={`${INPUT_CLASS} w-24 bg-white`}
                  inputMode="numeric"
                  placeholder="30"
                  value={form.valid_days}
                  onChange={(e) =>
                    patch({ valid_days: e.target.value.replace(/[^0-9]/g, "") })
                  }
                />
                일 후까지 사용 가능
              </div>
            )}
          </div>
        );
      })}
      {errors.expiry && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {errors.expiry}
        </p>
      )}
    </fieldset>
  );
}
