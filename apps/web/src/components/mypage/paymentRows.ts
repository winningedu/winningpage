// 결제/신청 목록 표가 공유하는 표시 헬퍼 — 학생 신청 내역(PaymentsTab)과
// 학부모 결제 내역(parent/ParentPaymentsTab)이 같은 규칙을 써야 한다.
// 두 화면이 각자 구현하면 같은 주문이 서로 다른 배지·다른 주문번호로 보인다.

import { formatDate } from "@winning/core/time/format.js";
import { PRICE_LABELS } from "@/components/pricing/price";
import { formatKRW } from "@/data/pricingCatalog";
import type { CashReceiptInfo } from "@/hooks/usePaymentConfirmation";

type OrderStatusInput = {
  id?: string;
  status_word?: string | null;
  approval_status?: string | null;
  approval_method?: string | null;
};

type RefundStatusInput = {
  order_id?: string;
  status?: string | null;
  approval_status?: string | null;
};

type RefundQuoteInput = {
  quote?: unknown;
  order_item_ids?: number[] | null;
};

// 승인/신청 일시 YYYY/MM/DD. 보는 사람 브라우저 시간대의 날짜다(문자열을 자르지 않는다).
export function formatApprovedAt(
  value: string | number | Date | null | undefined,
) {
  if (!value) return "-";
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return "-";
  return formatDate(instant).replaceAll("-", "/");
}

// 목록의 일시. 결제한 주문은 결제 시각, 결제 전이거나 입금 대기 주문은 신청 시각이다.
export function formatOrderListDate(order: {
  paid_at?: string | null | undefined;
  created_at?: string | null | undefined;
}) {
  return formatApprovedAt(order.paid_at || order.created_at);
}

// 표시용 주문번호. 실데이터의 토스 orderId(order_1785898468780_adf9e6aa,
// sql/10_pricing_orders.sql)에서 order_ 접두어만 뗀 전체 값을 그대로 보여준다
// (축약·말줄임 없음 — 주문번호 칼럼은 전체가 보이도록 폭을 맞춘다).
export function formatOrderId(id: string | number | null | undefined) {
  const raw = String(id || "");
  return raw.startsWith("order_") ? raw.slice("order_".length) : raw;
}

// 표시용 상품명 — 여러 상품이 담긴 주문도 order_name(대표 상품명 + "외 N건" 요약)
// 대신 order_items 전체를 ", "로 나열한다. order_items 조인이 없는 호출부(옛
// 쿼리, 아직 안 옮긴 화면)를 위해 order_name 폴백을 남겨 둔다.
export function formatProductNames(order: {
  order_name?: string | null;
  order_items?: { name: string }[] | null;
}) {
  if (order.order_items && order.order_items.length > 0) {
    return order.order_items.map((item) => item.name).join(", ");
  }
  return order.order_name || "";
}

// 현금영수증 링크(QA 시트 행310) — orders.raw.cashReceipt(useMyPageOrders.ts가
// raw->cashReceipt 로 얕게 뽑아 cash_receipt 필드에 싣는다)에서 화면이 실제로
// 쓰는 값만 골라낸다. receiptUrl 이 없으면(가상계좌 발급 전·현금영수증 미요청
// 주문) null — 폴백 없이 버튼 자체를 렌더하지 않게 하는 신호로 쓴다.
export function getCashReceipt(order: {
  cash_receipt?: CashReceiptInfo | null;
}): { receiptUrl: string; type?: string; issueNumber?: string } | null {
  const receiptUrl = order.cash_receipt?.receiptUrl?.trim();
  if (!receiptUrl) return null;
  return {
    receiptUrl,
    ...(order.cash_receipt?.type && { type: order.cash_receipt.type }),
    ...(order.cash_receipt?.issueNumber && {
      issueNumber: order.cash_receipt.issueNumber,
    }),
  };
}

// 서버가 정한 상태 말(fn_my_order_status)이 배지 키가 된다. 화면은 orders.status 로 다시 정하지 않는다.
const STATUS_WORD_KEY: Record<string, string> = {
  "결제 완료": "paid",
  "일부 환불": "refund_partial",
  "환불 완료": "refund_completed",
  "환불 대기": "refund_waiting",
  "결제 취소": "payment_canceled",
  "입금 기한 만료": "deposit_expired",
  "결제 대기": "pending",
};

// 환불 신청이 진행 중이어도 배지를 바꾸지 않는 상태 말. 주문이 이미 끝났거나 돈이 아직 들어오지 않았다.
const OPEN_REFUND_APPLIES = new Set(["결제 완료", "일부 환불"]);

// 열린 환불 신청의 처리 상태(서버 fn_order_has_open_refund_request).
const OPEN_REFUND_STATUSES = new Set([
  "requested",
  "reviewing",
  "approved",
  "processing",
  "cash_pending",
]);

// order + 매칭되는 refund_requests 최신 행으로 상태 배지 키를 계산한다.
// refunds 는 상위(MyPage)가 created_at desc 로 정렬해 내려주므로 첫 매칭이 최신이다.
//
// 결제 상태 자체(결제 완료, 일부 환불, 환불 완료, 환불 대기, 결제 취소, 입금 기한 만료, 결제 대기)는 서버의 status_word 다.
// refund_requests 는 축이 둘이다(sql/68) — status(어드민 처리축)와 approval_status(학부모 승인축).
// 결제 완료와 일부 환불인 주문에 환불 신청이 열려 있거나 반려됐으면 그 진행 상태를 먼저 보인다.
export function resolveOrderStatus(
  order: OrderStatusInput,
  refunds: RefundStatusInput[],
) {
  // 학부모가 다른 상품 구성으로 새로 결제해 이 주문을 대체함
  // (fn_parent_create_enrollment). 반려가 아니라 대체라 환불 대상이 아니다.
  if (order.approval_status === "superseded") return "superseded";

  // 학부모가 결제 요청(수강신청) 자체를 반려함(fn_respond_enrollment,
  // p_approve=false) — 돈이 들어온 적이 없는 주문이다.
  if (order.approval_status === "rejected") return "enrollment_parent_rejected";

  const word = order.status_word ?? "";
  // 모르는 말이 오면 서버 말 그대로 중립 배지에 보인다.
  const wordKey = STATUS_WORD_KEY[word] ?? word;
  if (word === "환불 대기") {
    // 서버는 열린 신청이 있으면 환불 대기라고 한다. 열린 신청 줄이 세부 배지를 정한다(fn_order_has_open_refund_request 와 같은 열림 규칙).
    const open = refunds.find(
      (r) =>
        r.order_id === order.id &&
        OPEN_REFUND_STATUSES.has(r.status ?? "") &&
        r.approval_status !== "rejected",
    );
    if (!open) return wordKey;
    return open.approval_status === "requested"
      ? "refund_approval_pending"
      : "refund_requested";
  }
  if (!OPEN_REFUND_APPLIES.has(word)) return wordKey;

  const refund = refunds.find((r) => r.order_id === order.id);
  if (!refund || refund.status === "completed") return wordKey;
  if (refund.status === "rejected") return "refund_rejected";

  if (refund.approval_status === "requested") return "refund_approval_pending";
  if (refund.approval_status === "rejected") return "refund_parent_rejected";

  return "refund_requested";
}

// 학부모 결제 내역에서 쓰는 상태. 학생이 결제한 주문(동의만 함)은 결제 완료 대신 "학생 결제 완료"로 보인다.
// 환불이 걸린 주문은 resolveOrderStatus 의 환불 상태가 먼저다.
export function resolveParentOrderStatus(
  order: OrderStatusInput,
  refunds: RefundStatusInput[],
) {
  const status = resolveOrderStatus(order, refunds);
  return status === "paid" && order.approval_method === "consent_only"
    ? "parent_student_paid"
    : status;
}

// 결제 전(status='pending') 주문의 상태 배지 키. 동의만 한 주문(approval_method='consent_only')만 새 문구를 쓰고,
// 학부모가 직접 결제하려고 수락한 주문은 지금 문구("결제 대기") 그대로다.
export function resolvePendingOrderStatus(
  order: Pick<OrderStatusInput, "approval_status" | "approval_method">,
  viewer: "parent" | "student",
) {
  if (order.approval_status !== "approved") return "enrollment_requested";
  if (order.approval_method !== "consent_only") return "enrollment_approved";
  return viewer === "parent" ? "parent_consented" : "student_consent_pay";
}

// 결제 내역 목록의 상태 묶음(소유자 결정 2026-12-10). 1 할 일, 2 진행 중, 3 완료, 4 종료.
const STATUS_GROUP: Record<string, number> = {
  enrollment_requested: 1,
  enrollment_approved: 1,
  pending: 1,
  student_consent_pay: 1,
  refund_approval_pending: 1,
  refund_requested: 2,
  refund_processing: 2,
  refund_waiting: 2,
  paid: 3,
  parent_student_paid: 3,
  refund_partial: 3,
};

// 상태 묶음 순, 같은 묶음은 신청일(created_at) 최신순으로 정렬한다. 모르는 상태 키는 종료 묶음이다.
// 신청일이 같거나 없으면 입력 순서를 지킨다(Array.sort 는 안정 정렬).
export function sortByStatusGroup<
  T extends { created_at?: string | null | undefined },
>(items: readonly T[], statusOf: (item: T) => string): T[] {
  const group = (item: T) => STATUS_GROUP[statusOf(item)] ?? 4;
  const time = (item: T) => Date.parse(item.created_at ?? "") || 0;
  return [...items].sort((a, b) => group(a) - group(b) || time(b) - time(a));
}

// refund 행의 quote(jsonb 산정 라인 배열, unknown)에서 대상 상품명들을 뽑아
// ", " 로 이어 붙인다. order_item_ids 가 비어 있으면(주문 전체 환불) 상품명
// 표기가 필요 없으므로 null을 돌려준다 — 호출부는 order_name 등 기존 표기로
// 폴백한다. quote 원소 키는 버전마다 달라(v9 레거시는 order_item_id가 없다)
// item_name 유무만 방어적으로 확인한다.
export function refundTargetNames(refund: RefundQuoteInput): string | null {
  if (!refund.order_item_ids || refund.order_item_ids.length === 0) {
    return null;
  }
  if (!Array.isArray(refund.quote)) return null;

  const names = refund.quote
    .map((line) =>
      line && typeof line === "object" && "item_name" in line
        ? (line as { item_name?: unknown }).item_name
        : undefined,
    )
    .filter((name): name is string => typeof name === "string");

  return names.length > 0 ? names.join(", ") : null;
}

export type DiscountOrderInput = {
  // 산 때의 패키지 구성을 읽는 주문 번호(bundleComposition.ts).
  id?: string | null;
  list_amount?: number | null;
  discount_amount?: number | null;
  order_items?:
    | {
        name: string;
        list_price?: number | null;
        price?: number | null;
        quantity?: number | null;
        // 번들 구성 내역 표기(태스크6, bundleComposition.ts) 용 — itemRows와
        // order_items는 항상 같은 순서·같은 길이라(computeDiscountBreakdown의
        // .map()) 호출부(OrderAmountBreakdown)가 인덱스로 짝지어 쓴다.
        product_id?: string | null;
      }[]
    | null;
  coupon_redemptions?:
    | {
        discount_amount: number;
        voided_at?: string | null;
        // PostgREST embed는 to-one 관계(coupon_redemptions.coupon_id -> coupons.id)를
        // 단일 객체로 반환한다(dev 실측: {"coupons":{"title":"..."}}). FK 메타데이터를
        // 못 읽는 환경이 배열로 줄 가능성까지 흡수하도록 유니온으로 받고, 접근은
        // couponTitle()이 양쪽을 처리한다.
        coupons?:
          | { title?: string | null }
          | { title?: string | null }[]
          | null;
      }[]
    | null;
};

type DiscountBreakdownRow = { label: string; amountText: string };

function couponTitle(
  rel:
    | { title?: string | null }
    | { title?: string | null }[]
    | null
    | undefined,
) {
  return (Array.isArray(rel) ? rel[0]?.title : rel?.title) ?? null;
}

// 결제요청 확인 모달(EnrollmentRequestModal)과 결제 상세 내역 모달
// (PaymentDetailModal)이 공유하는 "원금 → 할인 사유 → 쿠폰" 분해 로직.
// 두 화면이 각자 계산하면 같은 주문이 서로 다른 할인 내역으로 보일 수 있다.
//
// 서버 불변식(sql/55): list_amount - discount_amount = amount. discount_amount는
// "상품 할인 + 쿠폰 할인"의 합이라, 쿠폰 합(couponSum)을 뺀 나머지가 상품
// 할인(productDiscount)이다. order_items의 (list_price-price)*quantity 합이
// productDiscount와 정확히 맞아떨어지면 항목별로 쪼개 보여주고, 항목 합이 더
// 크면(비정상 — 스냅샷과 discount_amount 산정이 어긋난 경우) 항목 분해를 버리고
// 통합 한 줄로 폴백한다. 이렇게 하면 화면에 보이는 할인 행의 합은 항상
// discount_amount(서버 정본)와 일치한다.
export function computeDiscountBreakdown(order: DiscountOrderInput) {
  const activeRedemptions = (order.coupon_redemptions ?? []).filter(
    (r) => !r.voided_at,
  );
  const couponSum = activeRedemptions.reduce(
    (sum, r) => sum + r.discount_amount,
    0,
  );
  const productDiscount = Math.max(0, (order.discount_amount ?? 0) - couponSum);

  const itemDiscounts = (order.order_items ?? [])
    .map((item) => ({
      name: item.name,
      amount:
        ((item.list_price ?? 0) - (item.price ?? 0)) * (item.quantity ?? 1),
    }))
    .filter((d) => d.amount > 0);
  const itemDiscountSum = itemDiscounts.reduce((sum, d) => sum + d.amount, 0);
  const residual = productDiscount - itemDiscountSum;

  const discountRows: DiscountBreakdownRow[] = [];
  if (residual >= 0) {
    for (const d of itemDiscounts) {
      discountRows.push({
        label: `${d.name} 할인`,
        amountText: `-${formatKRW(d.amount)}`,
      });
    }
    if (residual > 0) {
      discountRows.push({
        label: PRICE_LABELS.productDiscount,
        amountText: `-${formatKRW(residual)}`,
      });
    }
  } else if (productDiscount > 0) {
    // 항목 합(itemDiscountSum) > discount_amount 기반 productDiscount 인
    // 비정상 케이스 — 정합 우선으로 통합 한 줄 폴백.
    discountRows.push({
      label: PRICE_LABELS.productDiscount,
      amountText: `-${formatKRW(productDiscount)}`,
    });
  }

  const couponRows: DiscountBreakdownRow[] = activeRedemptions.map((r) => {
    const title = couponTitle(r.coupons);
    return {
      label: title ? `쿠폰 · ${title}` : "쿠폰",
      amountText: `-${formatKRW(r.discount_amount)}`,
    };
  });

  // 결제 상품 나열 — "XXX 외 N건"(order_name) 대신 항목별로 이름과 가격을
  // 보여준다. 가격은 정가(list_price×수량)다 — 항목 행의 합이 바로 아래
  // 원금(list_amount)과 일치하고, 거기서 할인·쿠폰 행을 빼면 결제 금액에
  // 닿는 원장 구조를 유지하기 위해서다(판매가를 쓰면 항목 합과 원금이
  // 어긋나고 할인 행이 이중 차감으로 읽힌다). list_price가 없는 레거시
  // 스냅샷은 판매가로 폴백한다.
  const itemRows: DiscountBreakdownRow[] = (order.order_items ?? []).map(
    (item) => {
      const qty = item.quantity ?? 1;
      const unit = item.list_price || item.price || 0;
      return {
        label: qty > 1 ? `${item.name} ×${qty}` : item.name,
        amountText: formatKRW(unit * qty),
      };
    },
  );

  return {
    listAmount: order.list_amount ?? 0,
    itemRows,
    discountRows,
    couponRows,
    // discountRows+couponRows 금액의 합 — 표시 행들과 항상 정합한다(문자열
    // amountText 파싱 대신 couponSum+productDiscount 원본 숫자로 계산).
    discountTotal: couponSum + productDiscount,
    // OrderAmountBreakdown 의 요약(PriceSummary)이 나눠 보인다.
    productDiscount,
    couponSum,
  };
}
