import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { mappedErrorText, useSaveCoupon } from "@/pages/admin/coupons/api";
import {
  COUPON_SAVE_ERROR_TEXT,
  DESIGNATED_TITLE,
  SETTING_GROUP_TITLES,
} from "@/pages/admin/coupons/copy";
import {
  designatedErrors,
  designatedForm,
  designatedPayload,
} from "@/pages/admin/coupons/form";
import BasicSection from "@/pages/admin/coupons/form/BasicSection";
import BenefitSection from "@/pages/admin/coupons/form/BenefitSection";
import OperationSection from "@/pages/admin/coupons/form/OperationSection";
import SettingGroup from "@/pages/admin/coupons/form/SettingGroup";
import { COUPONS_PATH } from "@/pages/admin/coupons/paths";
import type { CouponForm } from "@/pages/admin/coupons/types";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

// 지정 발행 쿠폰 등록(CPN-02)과 수정(CPN-04). 목록에서 새 창으로 연다.
export default function DesignatedCouponPage() {
  const navigate = useNavigate();
  // view 권한이면 등록 버튼을 그리지 않는다.
  const canEdit = useCanEditSection();
  const save = useSaveCoupon(undefined);
  const [form, setForm] = useState<CouponForm>(designatedForm);
  const patch = (values: Partial<CouponForm>) =>
    setForm((prev) => ({ ...prev, ...values }));

  // 스크립트가 연 창이 아니면 브라우저가 닫지 않는다. 그때는 목록으로 간다.
  function leave() {
    window.close();
    if (!window.closed) navigate(COUPONS_PATH);
  }

  // 한 번 눌러 본 뒤에는 고치는 대로 글이 사라진다.
  const [submitted, setSubmitted] = useState(false);
  const errors = submitted ? designatedErrors(form) : {};

  async function submit(isDraft: boolean) {
    setSubmitted(true);
    if (Object.keys(designatedErrors(form)).length > 0) return;
    try {
      await save.mutateAsync(designatedPayload(form, isDraft));
    } catch (error) {
      console.error(error);
      toastError("등록 실패", mappedErrorText(error, COUPON_SAVE_ERROR_TEXT));
      return;
    }
    toastSuccess("저장 완료");
    leave();
  }

  return (
    <>
      <h1 className="mb-6 text-xl font-semibold">{DESIGNATED_TITLE}</h1>
      <SettingGroup title={SETTING_GROUP_TITLES.basic}>
        <BasicSection errors={errors} form={form} patch={patch} />
      </SettingGroup>
      <SettingGroup title={SETTING_GROUP_TITLES.benefit}>
        <BenefitSection errors={errors} form={form} patch={patch} />
      </SettingGroup>
      <SettingGroup title={SETTING_GROUP_TITLES.operation}>
        <OperationSection errors={errors} form={form} patch={patch} />
      </SettingGroup>

      {canEdit && (
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            size="lg"
            disabled={save.isPending}
            onClick={() => submit(false)}
          >
            등록
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            disabled={save.isPending}
            onClick={() => submit(true)}
          >
            임시저장
          </Button>
        </div>
      )}
    </>
  );
}
