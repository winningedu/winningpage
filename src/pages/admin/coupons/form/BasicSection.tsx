import { useId } from "react";
import { Input } from "@/components/ui/input";
import {
  DESIGNATED_NAME_LABEL,
  DESIGNATED_NAME_PLACEHOLDER,
  INPUT_CLASS,
} from "@/pages/admin/coupons/copy";
import TargetSection from "@/pages/admin/coupons/form/TargetSection";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 기본 설정: 쿠폰명과 발행 대상(CPN-02#2, #3).
export default function BasicSection({ form, patch }: CouponSectionProps) {
  const nameId = useId();

  return (
    <>
      <div className="flex flex-col gap-2">
        <label htmlFor={nameId} className="text-sm font-semibold">
          {DESIGNATED_NAME_LABEL}
        </label>
        <Input
          id={nameId}
          type="text"
          placeholder={DESIGNATED_NAME_PLACEHOLDER}
          value={form.title}
          onChange={(e) => patch({ title: e.target.value })}
          className={`${INPUT_CLASS} bg-white`}
        />
      </div>
      <TargetSection />
    </>
  );
}
