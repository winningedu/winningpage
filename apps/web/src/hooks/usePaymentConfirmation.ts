import { useMutation } from "@tanstack/react-query";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  type confirmPaymentBody,
  confirmPaymentResponse,
} from "@winning/shared/payment/confirm-payment.js";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { trackEvent } from "@/lib/analytics";
import { clearCart } from "@/lib/cart";
import { ApiError, api, hasSession } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";
import { queryClient } from "@/lib/queryClient";

// 결제 수단별 정보. 계약(packages/shared/payment/confirm-payment.ts)의 승인 응답에서 뽑는다.
// 가상계좌 refundReceiveAccount 는 결제 시점에 구매자가 미리 입력한 환불계좌다(토스 결제위젯이 요청하도록
// 설정한 경우에만 온다, ParentCheckout 의 virtualAccount 옵션은 이걸 요청하지 않아 거의 항상 비어 있다).
// 있으면 환불계좌 입력 폼(RefundRequestModal/RefundApprovalModal)이 프리필에 쓴다, 값을 지어내지 않고 실제로 있을 때만.
// 현금영수증은 가상계좌 결제 요청에 cashReceipt:{type:"소득공제"}를 넘기면 토스가 입금 확인 시 자동 발급하고,
// 발급 여부 판정은 receiptUrl 유무로 한다(MyPage 영수증 화면은 발급 전 주문에 빈 링크를 보여주면 안 된다).
export type CardInfo = NonNullable<PaymentInfo["card"]>;
export type VirtualAccountInfo = NonNullable<PaymentInfo["virtualAccount"]>;
export type EasyPayInfo = NonNullable<PaymentInfo["easyPay"]>;
export type CashReceiptInfo = NonNullable<PaymentInfo["cashReceipt"]>;

// 서버 승인 응답(토스 승인 응답에 이용 권한 부여 결과 access 를 얹은 것). 계약은 packages/shared/payment/confirm-payment.ts 다.
export type PaymentInfo = z.output<typeof confirmPaymentResponse>;

// login_required 도 error 와 분리한다. 승인 라우트는 로그인이 필요해서, 카드앱 전환 등으로 세션 없이
// 성공 주소에 돌아온 결제자는 실패 화면이 아니라 로그인으로 보내 같은 주소에서 승인을 이어 가게 한다.
// missing_params 는 error 와 분리한다 — 파라미터 없는 재방문(예: 가상계좌
// 구매자가 계좌번호를 다시 보려고 히스토리로 돌아오는 경우)은 실패가 아니라
// 정상적인 재방문이라 빨간 에러 취급을 하면 안 된다.
export type PaymentConfirmationStatus =
  | "confirming"
  | "done"
  | "error"
  | "login_required"
  | "missing_params";

// 요청을 보내기 전에 세션이 없음을 알았을 때 던진다. 서버의 401 UNAUTHENTICATED 와 같이 로그인으로 보낸다.
class LoginRequiredError extends Error {}

function isLoginRequired(error: unknown) {
  return (
    error instanceof LoginRequiredError ||
    (error instanceof ApiError &&
      error.status === 401 &&
      error.code === PROBLEM_CODE.UNAUTHENTICATED)
  );
}

// 토스 결제 응답의 method(한글)를 분석 이벤트 값으로 바꾼다.
function toAnalyticsMethod(method: string | null | undefined) {
  if (method === "카드") return "card";
  if (method === "간편결제") return "easy_pay";
  if (method === "계좌이체") return "transfer";
  return "other";
}

// 토스 승인 API 와 주문 재조회가 각각 최대 60초라 서버 응답이 약 120초까지 걸릴 수 있다
// (apps/api/_lib/tossFetch.ts 의 TOSS_TIMEOUT_MS 60초 x 2). 클라이언트 기본 15초에 끊기면 응답을 못 받고
// 서버만 승인을 끝내므로, 서버가 자기 타임아웃으로 돌려주는 problem 응답을 받을 수 있게 그보다 조금 길게 둔다.
const CONFIRM_TIMEOUT_MS = 130_000;

// 승인 한 번에 키 하나다. 응답을 못 받고(네트워크, 타임아웃) 다시 보내는 것만 같은 키를 쓴다.
// 서버는 5xx 도 끝난 결과로 24시간 저장해 같은 키에는 그대로 돌려주는데(apps/api/_lib/hono/idempotency.ts),
// 5xx(예: 토스 타임아웃) 뒤에는 라우트를 다시 돌려 토스 "이미 처리됨" 복구가 주문을 바로잡아야 한다.
// 그래서 서버 응답을 받은 뒤(성공, 4xx, 5xx)의 사용자 재시도는 새 키를 쓴다.
const confirmKey = idempotencyKey();

/**
 * 토스 결제 승인을 서버(apps/api/_routes/payment/confirm-payment.ts)에 확정 요청하고 결과를 반환한다.
 * 승인 성공 시 장바구니를 비우는 부수효과도 여기서 함께 처리한다.
 */
export function usePaymentConfirmation({
  paymentKey,
  orderId,
  amount,
}: {
  paymentKey: string | null;
  orderId: string | null;
  amount: string | null;
}) {
  const [status, setStatus] = useState<PaymentConfirmationStatus>("confirming");
  const [errorMsg, setErrorMsg] = useState("");
  const [payment, setPayment] = useState<PaymentInfo | null>(null); // 승인 응답(토스 raw)
  const confirm = useMutation({
    mutationFn: async (json: z.input<typeof confirmPaymentBody>) => {
      const path = "confirm-payment";
      if (!(await hasSession())) throw new LoginRequiredError();
      const { headers, done } = confirmKey.start(path, json);
      try {
        const result = await api
          .post(path, { json, headers, timeout: CONFIRM_TIMEOUT_MS })
          .json(confirmPaymentResponse);
        done();
        return result;
      } catch (error) {
        if (error instanceof ApiError && error.status !== null) done();
        throw error;
      }
    },
  });
  const confirmPayment = confirm.mutateAsync;

  useEffect(() => {
    if (!paymentKey || !orderId || !amount) {
      setStatus("missing_params");
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const result = await confirmPayment({ paymentKey, orderId, amount });

        if (cancelled) return;

        setPayment(result);
        setStatus("done");
        // 가상계좌는 입금 전(WAITING_FOR_DEPOSIT)이라 완료가 아니다. 입금은 DB 기준으로 센다.
        if (result.status === "DONE") {
          trackEvent("payment_complete", {
            method: toAnalyticsMethod(result.method),
          });
        }
        clearCart();
        // 결제 직후 이용권 상태가 바뀌었으므로(예: goal 미보유에서 보유로), 캐시된
        // entitlement(staleTime 15초, queryClient.ts)를 즉시 무효화한다, 그대로
        // 두면 방금 결제한 사용자가 최대 15초간 "이용권 없음" 판정을 그대로 받을
        // 수 있다. serviceKey별로 나누지 않고 'entitlement' 전체를 무효화한다,
        // (invalidateQueries는 부분 키 매칭이라 ['entitlement', userId, serviceKey]
        // 형태의 실제 키도 이 짧은 키로 전부 걸린다.)
        // 이 응답(access.granted)이 어떤 서비스에 권한을 부여했는지는 알지만,
        // 결제 완료 시점의 무효화 비용은 낮고 실수로 한 서비스를 빠뜨릴 위험이
        // 더 크다.
        queryClient.invalidateQueries({ queryKey: ["entitlement"] });
      } catch (err) {
        if (cancelled) return;
        if (isLoginRequired(err)) {
          setStatus("login_required");
          return;
        }
        setStatus("error");
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [paymentKey, orderId, amount, confirmPayment]);

  return { status, errorMsg, payment };
}
