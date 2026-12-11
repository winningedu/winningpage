import Field from "@/pages/admin/coupons/form/Field";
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
      <Field
        label="총 발행 수량"
        // number 칸은 틀린 글자를 빈 값으로 넘겨 한도 없음으로 저장된다.
        type="text"
        inputMode="numeric"
        placeholder="무제한"
        value={form.max_redemptions}
        error={errors.max_redemptions}
        onChange={(e) => patch({ max_redemptions: e.target.value })}
      />
    </>
  );
}
