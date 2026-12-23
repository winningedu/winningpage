import type { CouponSaveInput } from "@winning/shared/coupon/contract.js";
import { type ReactNode, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { mappedErrorText, useSaveCoupon } from "@/pages/admin/coupons/api";
import { COUPON_SAVE_ERROR_TEXT } from "@/pages/admin/coupons/copy";
import { COUPONS_PATH } from "@/pages/admin/coupons/paths";
import type {
  CouponForm,
  CouponFormErrors,
  CouponSectionProps,
} from "@/pages/admin/coupons/types";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { confirmAdmin } from "@/pages/admin/shared/confirmAdmin";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { useUnsavedGuard } from "@/pages/admin/shared/useUnsavedGuard";

interface CouponSettingScreenProps<F extends CouponForm> {
  id?: string | undefined;
  title: string;
  initial: () => F;
  // 등록과 임시저장을 막는 칸과 그 칸 아래에 알릴 글.
  errorsOf: (form: F, isDraft: boolean) => CouponFormErrors<F>;
  payloadOf: (form: F, isDraft: boolean) => CouponSaveInput;
  // 설정 묶음. 화면마다 칸이 다르다.
  children: (props: CouponSectionProps<F>) => ReactNode;
}

// 새 창에서 여는 쿠폰 등록과 수정 화면의 틀. 등록, 임시저장, 뒤로가기(CPN-02#10).
export default function CouponSettingScreen<F extends CouponForm>({
  id,
  title,
  initial,
  errorsOf,
  payloadOf,
  children,
}: CouponSettingScreenProps<F>) {
  const navigate = useNavigate();
  // view 권한이면 등록 버튼을 그리지 않는다.
  const canEdit = useCanEditSection();
  const save = useSaveCoupon(id);
  const [form, setForm] = useState<F>(initial);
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

  const patch = (values: Partial<F>) =>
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
  // 임시저장과 등록은 비워도 되는 칸이 달라 마지막에 누른 것을 기억한다.
  const [submittedDraft, setSubmittedDraft] = useState<boolean | null>(null);
  const errors = submittedDraft === null ? {} : errorsOf(form, submittedDraft);

  async function submit(isDraft: boolean) {
    setSubmittedDraft(isDraft);
    if (Object.keys(errorsOf(form, isDraft)).length > 0) return;
    try {
      await save.mutateAsync(payloadOf(form, isDraft));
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
      <AdminPageHeader title={title} />
      {children({ errors, form, patch })}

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
