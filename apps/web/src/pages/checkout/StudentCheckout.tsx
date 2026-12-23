import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import PackageBreakdown from "@/components/pricing/PackageBreakdown";
import PriceSummary from "@/components/pricing/PriceSummary";
import { usePackageAmounts } from "@/components/pricing/packageAmounts";
import { site } from "@/config/site";
import { formatKRW } from "@/data/pricingCatalog";
import { useTermsDocs } from "@/hooks/useTermsDocs";
import { trackEvent } from "@/lib/analytics";
import { useMyProfile } from "@/lib/mypage/hooks";
import { supabase } from "@/lib/supabase";
import { ANONYMOUS, getTossPayments } from "@/lib/toss";
import { checkoutOrderQuery, useAgreePaymentTerms } from "@/pages/checkout/api";
import {
  AgreementCheckRow,
  OrderNotActionable,
  PAY_METHODS,
  PAYER_NAME_MISSING_TEXT,
  PAYMENT_TERM_CODES,
  SECTION_HEADING,
} from "@/pages/checkout/CheckoutShared";
import EntitlementLastDays from "@/pages/checkout/EntitlementLastDays";
import { usePaymentAgreementHistory } from "@/pages/checkout/usePaymentAgreementHistory";

interface StudentCheckoutProps {
  orderId: string;
  /** 학부모가 본인 몫 주문을 직접 결제하는 경우. 미성년자 취소 고지는 학생 결제자에게만 보인다. */
  payerIsParent?: boolean;
}

// 학생 결제 화면(/checkout?order=<id>, 학생 로그인). 본인 주문(approval_method='self')과 학부모가 동의만 한 주문('consent_only')을 학생이 결제한다.
// 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1:
//   (나) "동의된 주문을 학생이 결제 화면에서 결제하는 길. 결제 약관 동의는 결제하는 학생이 한다."
//   (마) "학생 결제 화면에는 쿠폰을 두지 않는다(금액은 학부모가 동의한 요청 금액 그대로)."
//   끝 줄 "학생 결제 화면의 전자상거래법 제13조제3항 고지는 그대로 둔다."
// 그래서 쿠폰 선택이 없고, 금액은 주문의 amount 그대로 토스에 넘긴다. 서버(confirm-payment)가 결제자와 승인 방식, 학부모 연결, 반려를 토스 승인 전에 다시 본다.

// 전자상거래법 제13조제3항 고지 문구. 소유자가 2026-12-10에 승인했다.
const MINOR_NOTICE_TEXT =
  "미성년자가 법정대리인의 동의 없이 결제하면 학생 본인 또는 법정대리인이 이 결제를 취소할 수 있어요.";
const LOAD_FAILED_TEXT = "결제 요청 정보를 불러오지 못했습니다.";
const REJECTED_TEXT = "학부모가 이 결제 요청을 반려했어요.";
const WAITING_PARENT_TEXT = "학부모 동의를 기다리고 있어요.";
const ALREADY_PROCESSED_TEXT = "이미 처리된 결제 요청입니다.";
const GENERIC_FAIL_TEXT = "결제요청에 실패했습니다.";

// 학생이 결제자인 주문: 학부모 없이 만든 본인 주문과, 닫기 전에 동의만 함으로 승인된 주문(decisions parent-student-payment (1)-2, (2)-6).
const STUDENT_PAYS = ["self", "consent_only"];

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : err;
}

export default function StudentCheckout({
  orderId,
  payerIsParent = false,
}: StudentCheckoutProps) {
  const query = useQuery(checkoutOrderQuery(orderId));
  const [paymentAgreed, setPaymentAgreed] = usePaymentAgreementHistory();
  const agreeTerms = useAgreePaymentTerms();
  const profile = useMyProfile();
  const {
    packages,
    packageDiscount,
    isError: packagesFailed,
  } = usePackageAmounts(
    (query.data?.items ?? []).map((item) => ({
      productId: item.product_id,
      name: item.name,
      listPrice: item.list_price,
      price: item.price,
      quantity: item.quantity,
    })),
    orderId,
  );
  const {
    docs: paymentDocs,
    loading: paymentDocsLoading,
    error: paymentDocsError,
  } = useTermsDocs(PAYMENT_TERM_CODES);
  const paymentDocsStatus =
    paymentDocsError ?? (paymentDocsLoading ? "문서를 불러오는 중…" : null);
  const purchaseNoticeBody =
    paymentDocsStatus ?? paymentDocs?.refund_notice.content ?? "";
  const paymentAgreementBody =
    paymentDocsStatus ??
    (paymentDocs
      ? `[${paymentDocs.payment_terms.title}]\n${paymentDocs.payment_terms.content}\n\n[${paymentDocs.payment_consent.title}]\n${paymentDocs.payment_consent.content}`
      : "");
  const [checkedRefund, setCheckedRefund] = useState(false);
  const [checkedPayment, setCheckedPayment] = useState(false);
  const [expandedRefund, setExpandedRefund] = useState(false);
  const [expandedPayment, setExpandedPayment] = useState(false);
  const [payMethod, setPayMethod] = useState("card");
  const [loading, setLoading] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  if (query.isPending) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white pt-16">
        <p className="text-[0.875rem] font-medium text-ink-sub">
          결제 요청 정보를 불러오는 중입니다.
        </p>
      </main>
    );
  }
  if (query.isError) return <OrderNotActionable text={LOAD_FAILED_TEXT} />;

  const { order, items } = query.data;
  if (order.approval_status === "rejected") {
    return <OrderNotActionable text={REJECTED_TEXT} />;
  }
  if (order.approval_status === "requested") {
    return <OrderNotActionable text={WAITING_PARENT_TEXT} />;
  }
  if (
    order.status !== "pending" ||
    !STUDENT_PAYS.includes(order.approval_method)
  ) {
    return <OrderNotActionable text={ALREADY_PROCESSED_TEXT} />;
  }

  const paymentTermsReady =
    paymentAgreed === true || (checkedRefund && checkedPayment);
  const canPay =
    !loading && !profile.isPending && paymentTermsReady && items.length > 0;

  async function handlePay() {
    if (!canPay) return;
    // 결제자 이름은 토스 customerName 이다. 이름이 없으면 어떤 기록도 남기기 전에 막는다.
    const customerName = profile.data?.name?.trim();
    if (!customerName) {
      setPayError(PAYER_NAME_MISSING_TEXT);
      return;
    }
    setLoading(true);
    setPayError(null);
    try {
      // 결제 약관 동의 기록: 결제하는 학생이 한다. 실패하면 결제를 진행하지 않는다.
      if (paymentAgreed !== true) {
        const agreed = await agreeTerms
          .mutateAsync()
          .then(() => true)
          .catch((agreeError: unknown) => {
            console.error(
              "결제 약관 동의 기록 실패:",
              errorMessage(agreeError),
            );
            return false;
          });
        if (!agreed) {
          setPayError(GENERIC_FAIL_TEXT);
          setLoading(false);
          return;
        }
        setPaymentAgreed(true);
      }

      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData?.session?.user ?? null;

      const method =
        PAY_METHODS.find((m) => m.key === payMethod)?.tossMethod || "CARD";
      const tossPayments = await getTossPayments();
      const payment = tossPayments.payment({
        customerKey: user?.id ?? ANONYMOUS,
      });

      const commonPaymentParams = {
        amount: { currency: "KRW" as const, value: Number(order.amount) },
        orderId: order.id,
        orderName: order.order_name || `${site.brandName} 서비스`,
        successUrl: `${window.location.origin}/payment/success`,
        failUrl: `${window.location.origin}/payment/fail`,
        customerEmail: user?.email ?? null,
        customerName,
      };

      if (method === "VIRTUAL_ACCOUNT") {
        trackEvent("checkout_start", { method: "virtual_account" });
        await payment.requestPayment({
          method,
          ...commonPaymentParams,
          virtualAccount: {
            cashReceipt: { type: "소득공제" },
            validHours: 24,
          },
        });
      } else {
        trackEvent("checkout_start", { method: "card" });
        await payment.requestPayment({
          method,
          ...commonPaymentParams,
          card: {
            useEscrow: false,
            flowMode: "DEFAULT",
            useCardPoint: false,
            useAppCardOnly: false,
          },
        });
      }
    } catch (err) {
      if ((err as { code?: string } | null)?.code !== "USER_CANCEL") {
        console.error("결제 요청 실패:", err);
        setPayError(GENERIC_FAIL_TEXT);
      }
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-white pt-16">
      <div className="mx-auto w-full max-w-142.5 space-y-10 px-5 py-10">
        <section>
          <h1 className={`mb-5 ${SECTION_HEADING}`}>주문 상품</h1>
          <ul className="space-y-2">
            {items.map((item) => (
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

        {paymentAgreed === false && (
          <section className="space-y-2">
            <h2 className={`mb-4 ${SECTION_HEADING}`}>구매 전 확인사항</h2>
            <AgreementCheckRow
              label="위 내용을 모두 확인하였습니다."
              body={purchaseNoticeBody}
              checked={checkedRefund}
              expanded={expandedRefund}
              onToggleCheck={() =>
                paymentDocs && setCheckedRefund((prev) => !prev)
              }
              onToggleExpand={() => setExpandedRefund((prev) => !prev)}
            />
            <AgreementCheckRow
              label="결제 서비스 이용 약관, 개인정보 처리 동의"
              body={paymentAgreementBody}
              checked={checkedPayment}
              expanded={expandedPayment}
              onToggleCheck={() =>
                paymentDocs && setCheckedPayment((prev) => !prev)
              }
              onToggleExpand={() => setExpandedPayment((prev) => !prev)}
            />
          </section>
        )}

        <section>
          <h2 className={`mb-4 ${SECTION_HEADING}`}>결제 수단 선택</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {PAY_METHODS.map((m) => (
              <button
                key={m.key}
                type="button"
                aria-pressed={payMethod === m.key}
                onClick={() => setPayMethod(m.key)}
                className={`rounded-xl border px-3 py-3 text-[0.875rem] font-semibold transition ${
                  payMethod === m.key
                    ? "border-primary text-primary"
                    : "border-line text-ink"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h2 className={`mb-4 ${SECTION_HEADING}`}>결제 금액</h2>
          <PackageBreakdown packages={packages} isError={packagesFailed} />
          <PriceSummary
            listTotal={order.list_amount}
            productDiscount={order.discount_amount}
            packageDiscount={packageDiscount}
            total={order.amount}
          />
          <EntitlementLastDays orderId={orderId} />

          {!payerIsParent && (
            <p className="mt-3 text-[0.75rem] font-normal leading-[1.4] text-ink-sub">
              {MINOR_NOTICE_TEXT}
            </p>
          )}

          {payError && (
            <p
              aria-live="polite"
              className="mt-4 text-[0.75rem] font-medium leading-[1.4] text-error"
            >
              {payError}
            </p>
          )}

          <button
            type="button"
            onClick={handlePay}
            disabled={!canPay}
            className={`mt-6 w-full rounded-xl py-4 text-[0.875rem] font-semibold leading-5 transition ${
              canPay
                ? "bg-primary text-white hover:brightness-125"
                : "cursor-not-allowed border border-line bg-surface-card text-ink"
            }`}
          >
            {loading
              ? "결제창 여는 중…"
              : `${formatKRW(order.amount)} 결제하기`}
          </button>
          <p className="mt-3 text-center text-[0.75rem] font-normal leading-[1.4] text-ink-sub">
            결제는 토스페이먼츠를 통해 안전하게 처리됩니다.
          </p>
        </section>
      </div>
    </main>
  );
}
