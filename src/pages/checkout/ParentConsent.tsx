import { useState } from "react";
import { useNavigate } from "react-router";
import { formatKRW } from "@/data/pricingCatalog";
import { useTermsDocs } from "@/hooks/useTermsDocs";
import { ApiError } from "@/lib/http/client";
import { CHECKOUT_CODE } from "../../../shared/checkout/codes.js";
import { useConsentEnrollment } from "./api";
import {
  OrderNotActionable,
  PAYMENT_TERM_CODES,
  SECTION_HEADING,
} from "./CheckoutShared";
import { useEnrollmentOrder } from "./useEnrollmentOrder";

// 학부모 동의 화면(/checkout?order=<id>&consent=1). 학부모가 결제 없이 동의만 한다.
// 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가):
// "동의 화면은 결제 직전 확인과 같은 내용(상품, 금액, ... 환불 규칙)을 보이고 [동의]를 받는다. 동의 단계에서는 상품을 바꾸지 못한다."
// (바): "학부모가 \"동의\"만 할 때는 쿠폰을 붙이지 않는다. 쿠폰을 쓰려면 학부모가 지금처럼 직접 결제한다."
// 그래서 쿠폰 선택과 상품 변경 화면이 없고, 금액은 학생이 요청한 금액 그대로다.

// 신규 문구(사용자 승인 대기).
const LOAD_FAILED_TEXT = "결제 요청 정보를 불러오지 못했습니다.";
const ALREADY_PROCESSED_TEXT = "이미 처리된 결제 요청입니다.";
const NOT_PARENT_TEXT = "학부모 본인만 진행할 수 있는 결제 요청이에요.";
const LINK_REMOVED_TEXT = "학부모 연결이 해제되어 동의할 수 없어요.";
// 신규 카피, 승인 필요. 생년월일이 없거나 만 14세 미만으로 잠긴 두 경우를 함께 안내한다.
const AGE_NOT_ELIGIBLE_TEXT =
  "자녀가 만 14세 미만이거나 생년월일을 입력하지 않았으면 동의만 할 수 없어요. 직접 결제해 주세요.";
const GENERIC_FAIL_TEXT = "동의하지 못했습니다. 잠시 후 다시 시도해 주세요.";
const CONSENT_GUIDE_TEXT =
  "동의하면 학생이 위 금액으로 직접 결제해요. 쿠폰은 동의할 때 쓸 수 없고, 쿠폰을 쓰거나 상품을 바꾸려면 동의하지 않고 직접 결제해 주세요. 동의한 뒤에도 결제 전에는 반려할 수 있어요.";

function consentErrorText(error: unknown) {
  const code = error instanceof ApiError ? error.code : "";
  if (code === CHECKOUT_CODE.NOT_ORDER_PARENT) return NOT_PARENT_TEXT;
  if (code === CHECKOUT_CODE.ORDER_NOT_PENDING) return ALREADY_PROCESSED_TEXT;
  if (code === CHECKOUT_CODE.ORDER_NOT_FOUND) return LOAD_FAILED_TEXT;
  if (code === CHECKOUT_CODE.PARENT_LINK_REMOVED) return LINK_REMOVED_TEXT;
  if (code === CHECKOUT_CODE.STUDENT_AGE_NOT_ELIGIBLE)
    return AGE_NOT_ELIGIBLE_TEXT;
  return GENERIC_FAIL_TEXT;
}

export default function ParentConsent({ orderId }: { orderId: string }) {
  const navigate = useNavigate();
  const { order, orderItems, orderError, orderLoading } =
    useEnrollmentOrder(orderId);
  const consent = useConsentEnrollment();
  const { docs, loading, error } = useTermsDocs(PAYMENT_TERM_CODES);
  const [consentError, setConsentError] = useState<string | null>(null);

  if (orderLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white pt-16">
        <p className="text-[0.875rem] font-medium text-ink-sub">
          결제 요청 정보를 불러오는 중입니다.
        </p>
      </main>
    );
  }
  if (orderError === "not_found" || !order) {
    return <OrderNotActionable text={LOAD_FAILED_TEXT} />;
  }
  // 동의는 승인 전 주문에만 한다. 이미 동의했거나 수락한 주문은 이 화면에서 할 일이 없다.
  if (
    orderError === "not_actionable" ||
    order.approval_status !== "requested"
  ) {
    return <OrderNotActionable text={ALREADY_PROCESSED_TEXT} />;
  }

  const refundNoticeText =
    error ?? (loading ? "문서를 불러오는 중…" : docs?.refund_notice.content);

  function handleConsent() {
    setConsentError(null);
    consent.mutate(orderId, {
      onSuccess: () => navigate("/mypage?tab=payments"),
      onError: (mutationError) => {
        console.error("결제 동의 실패:", mutationError);
        setConsentError(consentErrorText(mutationError));
      },
    });
  }

  return (
    <main className="min-h-screen bg-white pt-16">
      <div className="mx-auto w-full max-w-142.5 space-y-10 px-5 py-10">
        <section>
          <h1 className={`mb-5 ${SECTION_HEADING}`}>결제 요청 동의</h1>
          <ul className="space-y-2">
            {orderItems.map((item) => (
              <li
                key={item.id}
                className="flex justify-between rounded-xl border border-line px-4 py-3.5 text-[0.875rem] font-medium text-ink"
              >
                <span>{item.name}</span>
                <span>{formatKRW(item.price * item.quantity)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className={`mb-4 ${SECTION_HEADING}`}>결제 금액</h2>
          <dl className="space-y-3 text-[0.875rem] font-medium leading-5 text-ink">
            <div className="flex justify-between">
              <dt>정가 합계</dt>
              <dd>{formatKRW(order.list_amount)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>장기이용 할인 금액</dt>
              <dd className="text-primary">
                {order.discount_amount > 0
                  ? `-${formatKRW(order.discount_amount)}`
                  : formatKRW(0)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-line pt-3 text-[1rem] font-semibold leading-[1.4]">
              <dt>총 결제 금액</dt>
              <dd>{formatKRW(order.amount)}</dd>
            </div>
          </dl>
        </section>

        <section>
          <h2 className={`mb-4 ${SECTION_HEADING}`}>구매 전 확인사항</h2>
          <p className="whitespace-pre-line break-keep rounded-xl border border-line px-4 py-3 text-[0.75rem] leading-relaxed text-ink-sub">
            {refundNoticeText}
          </p>
        </section>

        <section>
          <p className="text-[0.8125rem] font-medium leading-5 text-ink-sub">
            {CONSENT_GUIDE_TEXT}
          </p>
          {consentError && (
            <p
              aria-live="polite"
              className="mt-4 text-[0.75rem] font-medium leading-[1.4] text-error"
            >
              {consentError}
            </p>
          )}
          <button
            type="button"
            onClick={handleConsent}
            disabled={!docs || consent.isPending}
            className={`mt-6 w-full rounded-xl py-4 text-[0.875rem] font-semibold leading-5 transition ${
              docs && !consent.isPending
                ? "bg-primary text-white hover:brightness-125"
                : "cursor-not-allowed border border-line bg-surface-card text-ink"
            }`}
          >
            동의
          </button>
        </section>
      </div>
    </main>
  );
}
