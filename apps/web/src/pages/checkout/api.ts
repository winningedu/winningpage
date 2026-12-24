// 결제 화면의 서버 호출(/api/checkout/*). 응답은 packages/shared/checkout 의 zod 스키마로 읽는다. 읽기는 react-query 옵션으로, 쓰기는 useMutation 으로 둔다.
// 돈, 쿠폰을 바꾸는 POST 의 Idempotency-Key 는 사용자 행동 하나에 하나다. 실패한 같은 요청은 같은 키, 성공 뒤에는 새 키다(@/lib/http/idempotency).

import {
  queryOptions,
  skipToken,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { agreePaymentTermsResponse } from "@winning/shared/checkout/agree-payment-terms.js";
import {
  type couponByCodeBody,
  couponByCodeResponse,
} from "@winning/shared/checkout/coupon-by-code.js";
import { entitlementPreviewResponse } from "@winning/shared/checkout/entitlement-preview.js";
import { checkoutOrderResponse } from "@winning/shared/checkout/order.js";
import {
  type parentCreateEnrollmentBody,
  parentCreateEnrollmentResponse,
} from "@winning/shared/checkout/parent-create-enrollment.js";
import {
  type parentPurchaseBody,
  parentPurchaseResponse,
} from "@winning/shared/checkout/parent-purchase.js";
import { paymentAgreementResponse } from "@winning/shared/checkout/payment-agreement.js";
import { selfPurchaseResponse } from "@winning/shared/checkout/self-purchase.js";
import { usableCouponsResponse } from "@winning/shared/checkout/usable-coupons.js";
import {
  type requestEnrollmentBody,
  requestEnrollmentResponse,
} from "@winning/shared/payment/request-enrollment.js";
import type { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";

/** 결제 요청 주문과 상품. 화면을 열 때마다 새로 읽는다. */
export function checkoutOrderQuery(orderId: string) {
  return queryOptions({
    queryKey: ["checkout", "order", orderId],
    queryFn: ({ signal }) =>
      api
        .get("checkout/order", { searchParams: { orderId }, signal })
        .json(checkoutOrderResponse),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** 지금 결제하면 받는 서비스별 만료 시각. productIds 는 주문의 상품을 바꿔 고른 때만 넘기고, 비어 있으면 읽지 않는다. */
export function entitlementPreviewQuery(
  orderId: string,
  productIds?: string[],
) {
  return queryOptions({
    queryKey: ["checkout", "entitlement-preview", orderId, productIds],
    queryFn:
      productIds?.length === 0
        ? skipToken
        : ({ signal }) =>
            api
              .get("checkout/entitlement-preview", {
                searchParams: {
                  orderId,
                  ...(productIds && { productIds: productIds.join(",") }),
                },
                signal,
              })
              .json(entitlementPreviewResponse),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** 결제 약관 3종에 모두 동의한 적이 있는지. */
export function paymentAgreementQuery() {
  return queryOptions({
    queryKey: ["checkout", "payment-agreement"],
    queryFn: ({ signal }) =>
      api
        .get("checkout/payment-agreement", { signal })
        .json(paymentAgreementResponse),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** 로그인한 학생이 본인 명의로 결제할 수 있는지(만 14세 이상). */
export function selfPurchaseQuery() {
  return queryOptions({
    queryKey: ["checkout", "self-purchase"],
    queryFn: ({ signal }) =>
      api.get("checkout/self-purchase", { signal }).json(selfPurchaseResponse),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** 쓸 수 있는 쿠폰. 주문이 없거나 enabled 가 false 면 읽지 않는다. 학생 id 가 없으면 인자를 싣지 않는다. */
export function useUsableCoupons(
  order: {
    id: string;
    amount: number;
    student_profile_id: string | null;
  } | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["checkout", "usable-coupons", order?.id, order?.amount],
    queryFn:
      order && enabled
        ? ({ signal }) =>
            api
              .get("checkout/usable-coupons", {
                searchParams: {
                  orderId: order.id,
                  subtotal: order.amount,
                  ...(order.student_profile_id
                    ? { studentProfileId: order.student_profile_id }
                    : {}),
                },
                signal,
              })
              .json(usableCouponsResponse)
        : skipToken,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** 주문을 만들기 전에 쓸 수 있는 쿠폰. 장바구니 합계와 자녀 id 로 읽는다. cart 가 null 이면 읽지 않는다. */
export function usePurchaseCoupons(
  cart: { subtotal: number; studentProfileId: string } | null,
) {
  return useQuery({
    queryKey: ["checkout", "purchase-coupons", cart],
    queryFn: cart
      ? ({ signal }) =>
          api
            .get("checkout/usable-coupons", {
              searchParams: {
                subtotal: cart.subtotal,
                studentProfileId: cart.studentProfileId,
              },
              signal,
            })
            .json(usableCouponsResponse)
      : skipToken,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** 입력한 쿠폰 코드 조회. 읽기만 해서 키가 없다. */
export function useCouponByCode() {
  return useMutation({
    mutationFn: (json: z.input<typeof couponByCodeBody>) =>
      api.post("checkout/coupon-by-code", { json }).json(couponByCodeResponse),
  });
}

/** 결제 약관 동의 기록. 같은 행을 덮어쓰는 upsert 라 키가 없다. */
export function useAgreePaymentTerms() {
  return useMutation({
    mutationFn: () =>
      api.post("checkout/agree-payment-terms").json(agreePaymentTermsResponse),
  });
}

const parentCreateKey = idempotencyKey();

/** 상품을 바꿔 새 결제 요청을 만든다. */
export function useParentCreateEnrollment() {
  return useMutation({
    mutationFn: async (json: z.input<typeof parentCreateEnrollmentBody>) => {
      const path = "checkout/parent-create-enrollment";
      const { headers, done } = parentCreateKey.start(path, json);
      try {
        const result = await api
          .post(path, { json, headers })
          .json(parentCreateEnrollmentResponse);
        done();
        return result;
      } catch (error) {
        // 서버는 5xx 도 끝난 결과로 24시간 저장해 같은 키에 그대로 돌려준다. 응답을 받았으면 키를 풀어
        // 다시 시도가 라우트를 다시 돌게 한다(상태 검사가 두 번째 줄이다). 응답을 못 받은 재전송만 같은 키다.
        if (error instanceof ApiError && error.status !== null) done();
        throw error;
      }
    },
  });
}

const parentPurchaseKey = idempotencyKey();

/** 학부모가 본인 또는 연결된 자녀 몫으로 직접 주문을 만든다. 응답을 못 받은 재전송만 같은 키이고, 서버 응답을 받은 뒤에는 새 키다. */
export function useParentPurchase() {
  return useMutation({
    mutationFn: async (json: z.input<typeof parentPurchaseBody>) => {
      const path = "checkout/parent-purchase";
      const { headers, done } = parentPurchaseKey.start(path, json);
      try {
        const result = await api
          .post(path, { json, headers })
          .json(parentPurchaseResponse);
        done();
        return result;
      } catch (error) {
        // 서버는 5xx 도 끝난 결과로 저장해 같은 키에 돌려준다. 응답을 받았으면 키를 풀고, 못 받은 재전송만 같은 키를 쓴다.
        if (error instanceof ApiError && error.status !== null) done();
        throw error;
      }
    },
  });
}

const requestEnrollmentKey = idempotencyKey();

/** 학생이 결제 요청(수강신청)을 만든다. 응답을 못 받은 재전송만 같은 키이고, 서버 응답(성공, 4xx, 5xx)을 받은 뒤에는 새 키다. */
export function useRequestEnrollment() {
  return useMutation({
    mutationFn: async (json: z.input<typeof requestEnrollmentBody>) => {
      const path = "request-enrollment";
      const { headers, done } = requestEnrollmentKey.start(path, json);
      try {
        const result = await api
          .post(path, { json, headers })
          .json(requestEnrollmentResponse);
        done();
        return result;
      } catch (error) {
        // 서버는 5xx 도 끝난 결과로 24시간 저장해 같은 키에 그대로 돌려준다. 5xx 뒤의 다시 시도는 라우트를
        // 다시 돌려야 하므로(WC043 중복 요청 가드가 두 번째 줄이다) 응답을 받았으면 키를 푼다.
        // 응답을 못 받은 재전송(네트워크, 타임아웃)만 같은 키를 쓴다.
        if (error instanceof ApiError && error.status !== null) done();
        throw error;
      }
    },
  });
}
