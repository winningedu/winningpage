import Field from "@/pages/admin/coupons/form/Field";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 총 발행 수량(CPN-01#9). 비우면 한도가 없다.
export default function QuantityField({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  return (
    <Field
      label="총 발행 수량"
      // number 칸은 틀린 글자를 빈 값으로 넘겨 한도 없음으로 저장된다.
      type="text"
      inputMode="numeric"
      // 무작위 코드는 수량이 필수라 무제한 안내를 보이지 않는다.
      placeholder={form.code_shape === "random" ? undefined : "무제한"}
      value={form.max_redemptions}
      error={errors.max_redemptions}
      onChange={(e) => patch({ max_redemptions: e.target.value })}
    />
  );
}
