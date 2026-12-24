import Field from "@/pages/admin/coupons/form/Field";
import QuantityField from "@/pages/admin/coupons/form/QuantityField";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 운영 설정: 사용 기간과 총 발행 수량(CPN-02#9, CPN-01#9).
export default function OperationSection({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  return (
    <>
      <Field
        label="사용 시작일"
        type="date"
        value={form.valid_from}
        error={errors.valid_from}
        onChange={(e) => patch({ valid_from: e.target.value })}
      />
      <Field
        label="사용 종료일"
        type="date"
        value={form.valid_until}
        error={errors.valid_until}
        onChange={(e) => patch({ valid_until: e.target.value })}
      />
      <QuantityField errors={errors} form={form} patch={patch} />
    </>
  );
}
