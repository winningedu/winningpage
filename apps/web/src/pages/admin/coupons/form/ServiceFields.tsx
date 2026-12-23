import { SERVICE_COUPON_PROGRAMS } from "@winning/shared/coupon/service.js";
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { INPUT_CLASS } from "@/pages/admin/coupons/copy";
import { isPeriodOnlyService } from "@/pages/admin/coupons/form";
import Field from "@/pages/admin/coupons/form/Field";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 서비스 제공의 칸: 제공할 서비스, 횟수, 이용기간(CPN-02#4).
export default function ServiceFields({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  const id = useId();
  const periodOnly = isPeriodOnlyService(form.service_program_key);

  return (
    <>
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="text-sm font-semibold">
          제공할 서비스
        </label>
        <NativeSelect
          id={id}
          className="w-full [&>select]:h-9"
          value={form.service_program_key}
          onChange={(e) => patch({ service_program_key: e.target.value })}
        >
          <option value="">선택</option>
          {SERVICE_COUPON_PROGRAMS.map((program) => (
            <option key={program.key} value={program.key}>
              {program.label}
            </option>
          ))}
        </NativeSelect>
        {errors.service_program_key && (
          <p className="text-xs text-destructive">
            {errors.service_program_key}
          </p>
        )}
      </div>
      {!periodOnly && (
        <Field
          label="횟수"
          unit="회"
          type="number"
          placeholder="0"
          value={form.service_sessions}
          error={errors.service_sessions}
          onChange={(e) =>
            patch({ service_sessions: e.target.value.replace(/[^0-9]/g, "") })
          }
        />
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">이용기간</legend>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex min-h-6 items-center gap-2 py-1 text-sm">
            <input
              type="radio"
              name={id}
              className="size-4 accent-primary"
              checked={periodOnly || form.service_period === "months"}
              onChange={() => patch({ service_period: "months" })}
            />
            받은 날부터 N개월
          </label>
          <span className="w-24">
            <Input
              type="number"
              aria-label="개월 수"
              className={`${INPUT_CLASS} bg-white`}
              value={form.service_months}
              onChange={(e) =>
                patch({
                  service_period: "months",
                  service_months: e.target.value.replace(/[^0-9]/g, ""),
                })
              }
            />
          </span>
          <span className="text-sm">개월</span>
        </div>
        {!periodOnly && (
          <label className="inline-flex min-h-6 items-center gap-2 py-1 text-sm">
            <input
              type="radio"
              name={id}
              className="size-4 accent-primary"
              checked={form.service_period === "unlimited"}
              onChange={() =>
                patch({ service_period: "unlimited", service_months: "" })
              }
            />
            제한 없음
          </label>
        )}
        {errors.service_months && (
          <p className="text-xs text-destructive">{errors.service_months}</p>
        )}
      </fieldset>
    </>
  );
}
