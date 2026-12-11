import {
  DESIGNATED_NAME_LABEL,
  DESIGNATED_NAME_PLACEHOLDER,
} from "@/pages/admin/coupons/copy";
import Field from "@/pages/admin/coupons/form/Field";
import TargetSection from "@/pages/admin/coupons/form/TargetSection";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 기본 설정: 쿠폰명과 발행 대상(CPN-02#2, #3).
export default function BasicSection({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  return (
    <>
      <Field
        label={DESIGNATED_NAME_LABEL}
        placeholder={DESIGNATED_NAME_PLACEHOLDER}
        value={form.title}
        error={errors.title}
        onChange={(e) => patch({ title: e.target.value })}
      />
      <TargetSection />
    </>
  );
}
