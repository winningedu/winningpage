import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import MyPageModalShell from "@/components/mypage/MyPageModalShell";
import ModalFooter from "@/components/mypage/modal/ModalFooter";
import RejectReasonField from "@/components/mypage/modal/RejectReasonField";
import OrderAmountBreakdown from "@/components/mypage/OrderAmountBreakdown";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useRespondEnrollment } from "@/lib/checkout/hooks";
import { ApiError } from "@/lib/http/client";
import { CHECKOUT_CODE } from "../../../../shared/checkout/codes.js";

// 학부모 결제요청 확인 모달 — 자녀가 올린 결제 요청을 결제하거나 반려한다.
//
// ⚠ 시안 없음. 확정 디자인(3967:3944)의 "결제 신청하기" 섹션은 표와
// `결제 진행하기` 칩까지만 그려져 있고 **반려 경로가 없다.** 그런데 반려가
// 없으면 자녀가 잘못 신청한 요청을 학부모가 치울 방법이 아예 없다(결제하거나
// 영원히 남거나 둘 중 하나). 서버에는 이미 fn_respond_enrollment(p_approve
// =false)가 있어서 화면만 붙였다. 노출 문구는 전부 신규 카피 — 승인 필요.
//
// 버튼은 [닫기|반려|결제]가 기본이다. 학부모가 결제 없이 동의만 하는 길(1-1 (가))이 생겨, 승인 전 주문에는 [동의]가 더해지고
// 동의만 한 주문(approval_method='consent_only')은 학생만 결제하므로 [결제]가 빠진다(반려는 그대로 된다). 서버가
// sql/86 부터 반려를 approved 건까지 허용해서(수락은 했지만 아직 결제 전),
// 화면에서 분기해 숨길 이유가 없어졌다. 반려 사유는 서버가 필수로 요구한다
// (WC025) — 자녀가 왜 반려됐는지 알아야 다시 신청할 수 있기 때문이다.
// 학생 쪽 뱃지 문구가 "학부모 반려"라 거절이 아닌 반려가 정본 용어.

const REASON_REQUIRED_TEXT = "반려 사유를 입력해 주세요.";
const RESPOND_ERROR_TEXT: Record<string, string> = {
  [CHECKOUT_CODE.ORDER_NOT_FOUND]: "요청을 찾을 수 없습니다.",
  [CHECKOUT_CODE.NOT_ORDER_PARENT]: "이 요청에 응답할 권한이 없습니다.",
  [CHECKOUT_CODE.ORDER_NOT_PENDING]: "이미 처리된 요청입니다.",
  [CHECKOUT_CODE.REJECT_REASON_REQUIRED]: REASON_REQUIRED_TEXT,
  [CHECKOUT_CODE.PAYMENT_IN_PROGRESS]:
    "학생이 지금 결제하고 있어 반려할 수 없습니다.",
};
// 신규 카피, 승인 필요.
const CONSENT_UNAVAILABLE_TEXT =
  "자녀가 만 14세 미만이거나 생년월일을 입력하지 않았으면 동의만 할 수 없어요. 직접 결제해 주세요.";
const RESPOND_UNKNOWN_ERROR_TEXT =
  "처리에 실패했습니다. 잠시 후 다시 시도해 주세요.";

type EnrollmentOrder = {
  id: string;
  order_name?: string | null;
  amount: number;
  approval_status?: string;
  approval_method?: string;
  student_profile_id?: string;
  // 자녀가 만 14세 이상이라 본인 명의로 결제할 수 있는지(pending-orders 응답). 거짓이면 [동의]를 숨긴다.
  student_can_pay_alone?: boolean;
  order_items?: {
    name: string;
    list_price?: number;
    price?: number;
    quantity?: number;
    // 번들 구성 내역 표기(태스크6, bundleComposition.ts) — OrderAmountBreakdown이
    // 소비한다. ParentPaymentsTab.tsx reloadPending의 select가 이미 이 컬럼을
    // 담아 넘겨준다(그쪽 Order 타입과 동일 이유).
    product_id?: string | null;
  }[];
  list_amount?: number;
  discount_amount?: number;
  coupon_redemptions?: {
    discount_amount: number;
    voided_at?: string | null;
    coupons?: { title?: string | null } | { title?: string | null }[] | null;
  }[];
};

type EnrollmentRequestModalProps = {
  open: boolean;
  order: EnrollmentOrder | null;
  childName?: string;
  onClose: () => void;
  onRejected?: () => void;
};

export default function EnrollmentRequestModal({
  open,
  order,
  childName,
  onClose,
  onRejected,
}: EnrollmentRequestModalProps) {
  const navigate = useNavigate();

  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const respond = useRespondEnrollment();
  const saving = respond.isPending;
  const [errorMsg, setErrorMsg] = useState("");

  const reject = useCallback(async () => {
    if (!order?.id || saving) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setErrorMsg(REASON_REQUIRED_TEXT);
      return;
    }

    setErrorMsg("");

    try {
      // couponIds 는 수락에만 쓴다, 반려 흐름에서는 키 자체를 생략한다.
      await respond.mutateAsync({
        orderId: order.id,
        approve: false,
        rejectReason: trimmed,
      });
    } catch (error) {
      console.error("결제 요청 거절 실패:", error);
      setErrorMsg(
        (error instanceof ApiError && RESPOND_ERROR_TEXT[error.code]) ||
          RESPOND_UNKNOWN_ERROR_TEXT,
      );
      return;
    }

    setRejecting(false);
    setReason("");
    onRejected?.();
  }, [order, saving, reason, onRejected, respond]);

  if (!open || !order) return null;

  const canConsent = order.approval_status === "requested";
  const consentBlockedByAge =
    canConsent && order.student_can_pay_alone === false;

  return (
    <MyPageModalShell
      open={open}
      onClose={onClose}
      size="sm"
      title="결제 요청을 확인해주세요"
      subtitle={
        childName
          ? `${childName} 학생이 신청한 서비스예요.`
          : "자녀가 신청한 서비스예요."
      }
      footer={
        rejecting ? (
          <ModalFooter
            buttons={[
              {
                key: "cancel",
                label: "취소",
                variant: "neutral",
                onClick: () => {
                  setRejecting(false);
                  setReason("");
                  setErrorMsg("");
                },
              },
              {
                key: "reject",
                label: saving ? "처리 중..." : "반려하기",
                variant: "destructive",
                disabled: saving,
                onClick: reject,
              },
            ]}
          />
        ) : (
          <ModalFooter
            buttons={[
              {
                key: "close",
                label: "닫기",
                variant: "neutral",
                onClick: onClose,
              },
              {
                key: "reject",
                label: "반려",
                variant: "destructive-outline",
                onClick: () => setRejecting(true),
              },
              ...(canConsent && !consentBlockedByAge
                ? [
                    {
                      key: "consent",
                      label: "동의",
                      variant: "primary" as const,
                      onClick: () =>
                        navigate(
                          `/checkout?order=${encodeURIComponent(order.id)}&consent=1`,
                        ),
                    },
                  ]
                : []),
              ...(order.approval_method === "consent_only"
                ? []
                : [
                    {
                      key: "pay",
                      label: "결제",
                      variant: "primary" as const,
                      onClick: () =>
                        navigate(
                          `/checkout?order=${encodeURIComponent(order.id)}`,
                        ),
                    },
                  ]),
            ]}
          />
        )
      }
    >
      <ScrollArea className="flex-1 px-6">
        <div className="mt-6">
          <OrderAmountBreakdown
            order={order}
            amount={order.amount}
            fallbackName={order.order_name ?? undefined}
          />
        </div>

        {consentBlockedByAge && !rejecting && (
          <p className="mt-4 break-keep text-[0.8125rem] leading-5 text-ink-sub">
            {CONSENT_UNAVAILABLE_TEXT}
          </p>
        )}

        {rejecting && (
          <RejectReasonField
            value={reason}
            onChange={setReason}
            placeholder="반려 사유를 입력해 주세요. 자녀에게 전달됩니다."
          />
        )}

        {errorMsg && (
          <p className="mt-4 text-[0.8125rem] text-error">{errorMsg}</p>
        )}
      </ScrollArea>
    </MyPageModalShell>
  );
}
