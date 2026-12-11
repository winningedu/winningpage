import { useState } from "react";
import {
  DESIGNATED_TITLE,
  SETTING_GROUP_TITLES,
} from "@/pages/admin/coupons/copy";
import { emptyForm } from "@/pages/admin/coupons/form";
import BasicSection from "@/pages/admin/coupons/form/BasicSection";
import BenefitSection from "@/pages/admin/coupons/form/BenefitSection";
import OperationSection from "@/pages/admin/coupons/form/OperationSection";
import SettingGroup from "@/pages/admin/coupons/form/SettingGroup";
import type { CouponForm } from "@/pages/admin/coupons/types";

// 지정 발행 쿠폰 등록(CPN-02)과 수정(CPN-04). 목록에서 새 창으로 연다.
export default function DesignatedCouponPage() {
  const [form, setForm] = useState<CouponForm>(emptyForm);
  const patch = (values: Partial<CouponForm>) =>
    setForm((prev) => ({ ...prev, ...values }));

  return (
    <>
      <h1 className="mb-6 text-xl font-semibold">{DESIGNATED_TITLE}</h1>
      <SettingGroup title={SETTING_GROUP_TITLES.basic}>
        <BasicSection form={form} patch={patch} />
      </SettingGroup>
      <SettingGroup title={SETTING_GROUP_TITLES.benefit}>
        <BenefitSection form={form} patch={patch} />
      </SettingGroup>
      <SettingGroup title={SETTING_GROUP_TITLES.operation}>
        <OperationSection form={form} patch={patch} />
      </SettingGroup>
    </>
  );
}
