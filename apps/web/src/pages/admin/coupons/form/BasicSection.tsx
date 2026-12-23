import type { ReactNode } from "react";
import {
  DESIGNATED_NAME_LABEL,
  DESIGNATED_NAME_PLACEHOLDER,
} from "@/pages/admin/coupons/copy";
import Field from "@/pages/admin/coupons/form/Field";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

interface BasicSectionProps extends CouponSectionProps {
  // 발행 대상 칸. 지정 발행과 자동발급이 다르다.
  target: ReactNode;
}

// 기본 설정: 쿠폰명과 발행 대상(CPN-02#2, #3, CPN-03#2, #3).
export default function BasicSection({
  errors,
  form,
  patch,
  target,
}: BasicSectionProps) {
  return (
    <>
      <Field
        label={DESIGNATED_NAME_LABEL}
        placeholder={DESIGNATED_NAME_PLACEHOLDER}
        value={form.title}
        error={errors.title}
        onChange={(e) => patch({ title: e.target.value })}
      />
      {target}
    </>
  );
}
