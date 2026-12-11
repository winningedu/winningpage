import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import {
  mappedErrorText,
  useCoupon,
  useLoadErrorToast,
  useSaveCoupon,
} from "@/pages/admin/coupons/api";
import {
  COUPON_SAVE_ERROR_TEXT,
  DESIGNATED_TITLE,
  SETTING_GROUP_TITLES,
} from "@/pages/admin/coupons/copy";
import {
  designatedErrors,
  designatedForm,
  designatedPayload,
  FORM_KEYS,
  rowToForm,
} from "@/pages/admin/coupons/form";
import BasicSection from "@/pages/admin/coupons/form/BasicSection";
import BenefitSection from "@/pages/admin/coupons/form/BenefitSection";
import OperationSection from "@/pages/admin/coupons/form/OperationSection";
import SettingGroup from "@/pages/admin/coupons/form/SettingGroup";
import { COUPONS_PATH } from "@/pages/admin/coupons/paths";
import type { CouponForm } from "@/pages/admin/coupons/types";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { confirmAdmin } from "@/pages/admin/shared/confirmAdmin";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminDetailSkeleton } from "@/pages/admin/shared/skeletons/AdminDetailSkeleton";
import { useUnsavedGuard } from "@/pages/admin/shared/useUnsavedGuard";

// 지정 발행 쿠폰 등록(new/designated)과 수정(:id/designated). 목록에서 새 창으로 연다.
// 수정은 임시저장 중인 쿠폰만 연다(CPN-01#13, CPN-04#1).
export default function DesignatedCouponPage() {
  const { id } = useParams();
  const coupon = useCoupon(id);
  useLoadErrorToast(coupon.error);

  if (id === undefined)
    return <DesignatedCouponView initial={designatedForm} />;
  if (!coupon.data) {
    if (coupon.error) return <Navigate to={COUPONS_PATH} replace />;
    return (
      <AdminDetailSkeleton
        rows={FORM_KEYS.length}
        label="쿠폰 정보를 불러오는 중입니다."
      />
    );
  }
  if (!coupon.data.is_draft) return <Navigate to={COUPONS_PATH} replace />;

  const row = coupon.data;
  return (
    <DesignatedCouponView key={id} id={id} initial={() => rowToForm(row)} />
  );
}

interface DesignatedCouponViewProps {
  id?: string;
  initial: () => CouponForm;
}

function DesignatedCouponView({ id, initial }: DesignatedCouponViewProps) {
  const navigate = useNavigate();
  // view 권한이면 등록 버튼을 그리지 않는다.
  const canEdit = useCanEditSection();
  const save = useSaveCoupon(id);
  const [form, setForm] = useState<CouponForm>(initial);
  const [opened] = useState(form);
  const entered = JSON.stringify(form) !== JSON.stringify(opened);
  // 저장했거나 버리기로 했다. 이때부터 화면을 나갈 때 묻지 않는다.
  const [leaving, setLeaving] = useState(false);
  useUnsavedGuard(entered && !leaving);

  // 위 훅이 확인을 거둔 다음에 닫는다. 스크립트가 연 창이 아니면 브라우저가 닫지
  // 않으므로 그때는 목록으로 간다.
  useEffect(() => {
    if (!leaving) return;
    window.close();
    if (!window.closed) navigate(COUPONS_PATH);
  }, [leaving, navigate]);

  const patch = (values: Partial<CouponForm>) =>
    setForm((prev) => ({ ...prev, ...values }));

  async function goBack() {
    if (
      entered &&
      !(await confirmAdmin({
        title: "저장하지 않은 변경이 있어요",
        description: "이 화면을 나가면 고친 내용이 사라져요.",
        confirmLabel: "나가기",
        cancelLabel: "계속 수정",
        destructive: true,
      }))
    )
      return;
    setLeaving(true);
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
    setLeaving(true);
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

      <div className="flex justify-end gap-2">
        {canEdit && (
          <>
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
          </>
        )}
        <Button type="button" size="lg" variant="ghost" onClick={goBack}>
          뒤로가기
        </Button>
      </div>
    </>
  );
}
