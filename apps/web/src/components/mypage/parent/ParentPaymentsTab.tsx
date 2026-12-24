import { useQuery } from "@tanstack/react-query";
import { pendingOrdersResponse } from "@winning/shared/mypage/pending-orders.js";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import PaymentDetailModal from "@/components/mypage/PaymentDetailModal";
import PaymentStatusBadge from "@/components/mypage/PaymentStatusBadge";
import PaymentsLoadError from "@/components/mypage/PaymentsLoadError";
import PaymentTable from "@/components/mypage/PaymentTable";
import EnrollmentRequestModal from "@/components/mypage/parent/EnrollmentRequestModal";
import RefundApprovalModal from "@/components/mypage/parent/RefundApprovalModal";
import {
  formatApprovedAt,
  formatOrderId,
  formatOrderListDate,
  formatProductNames,
  refundTargetNames,
  resolveParentOrderStatus,
  resolvePendingOrderStatus,
  sortByStatusGroup,
} from "@/components/mypage/paymentRows";
import ReceiptModal from "@/components/mypage/ReceiptModal";
import RefundAccountModal from "@/components/mypage/RefundAccountModal";
import RefundNoticeModal from "@/components/mypage/RefundNoticeModal";
import RefundReapplyModal from "@/components/mypage/RefundReapplyModal";
import RefundRequestModal from "@/components/mypage/RefundRequestModal";
import { site } from "@/config/site";
import { useAuth } from "@/context/AuthProvider";
import { formatKRW } from "@/data/pricingCatalog";
import type {
  CardInfo,
  CashReceiptInfo,
  EasyPayInfo,
  VirtualAccountInfo,
} from "@/hooks/usePaymentConfirmation";
import { api } from "@/lib/http/client";
import { useMyChildren } from "@/lib/mypage/hooks";

// 학부모 "결제 내역" 탭 — 확정 디자인 3967:3944(내용 있음) / 3967:4412(빈 상태).
//
// "지난 결제내역" 제목 하나 아래 단일 표로 세 출처의 행을 합쳐 보여준다.
// 학부모가 "지금 내가 할 일"을 위에서부터 보게 하는 순서로 합친다 — 자녀가
// 올린 것(환불 요청 → 결제 요청)이 먼저고, 끝난 것이 뒤다. 각 행은 kind로
// 구분하고 클릭·상태 배지 렌더링을 kind에 따라 분기한다.
//
//   kind: "refund"   자녀가 보낸 환불 요청(approval_status='requested').
//                    행을 누르면 확인 모달이 열리고 거기서 금액을 본다
//                    (RefundApprovalModal — 학생 화면엔 금액이 없다).
//   kind: "pending"  자녀가 보낸 결제 요청(status='pending'). row 전체 클릭이
//                    유일한 트리거이고, approval_status 와 무관하게 항상
//                    승인/거절 확인 모달(EnrollmentRequestModal)을 먼저 연다 —
//                    거기서 "결제 진행하기"를 눌러야 /checkout 으로 간다.
//                    approved 인 건(수락까지 끝나고 결제창만 닫힌 경우)은 모달의
//                    거절 버튼이 "닫기"로 바뀔 뿐, 모달을 거치는 건 동일하다.
//   kind: "history"  결제가 끝난 주문(paid/waiting_deposit). 주문번호를 누르면
//                    기존 결제 상세 → 영수증/환불 신청 체인으로 이어진다.
//
// date 열은 승인 전(요청 시점)과 결제 완료(승인 시점) 행이 섞이므로 라벨을
// "일시"로 통일한다(값 자체는 kind별로 다른 시점을 그대로 보여준다).
//
// 자녀 이름은 fn_parent_children(sql/73)으로만 얻을 수 있다 — profiles_select_own
// 때문에 학부모가 자녀 프로필을 직접 못 읽는다.

const TABLE_HEADERS = {
  id: "주문번호",
  date: "일시",
  product: "상품",
  amount: "결제 금액",
  status: "상태",
};

type Order = {
  id: string;
  order_name?: string | null;
  amount: number;
  status?: string;
  status_word?: string;
  max_refund_amount?: number;
  approval_status?: string;
  approval_method?: string;
  reject_reason?: string | null;
  student_profile_id?: string;
  created_at?: string;
  paid_at?: string | null;
  method?: string | null;
  vat?: number | string | null;
  // 영수증(ReceiptModal) 전용 — useMyPageOrders.ts 와 동일 이유(그쪽 주석 참고).
  card?: CardInfo | null;
  virtual_account?: VirtualAccountInfo | null;
  easy_pay?: EasyPayInfo | null;
  cash_receipt?: CashReceiptInfo | null;
  approved_at?: string | null;
  is_fake_entitlement?: boolean;
  order_items?: {
    name: string;
    list_price?: number;
    price?: number;
    quantity?: number;
    // 번들 구성 내역 표기(태스크6, bundleComposition.ts) 용 — useMyPageOrders.ts
    // 와 동일 이유(그쪽 주석 참고).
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

type Refund = {
  // refund_requests.id는 bigint PK다(orders.id와 달리 uuid가 아니다).
  id: number;
  order_id?: string;
  order_name?: string | null;
  amount: number;
  gross_amount?: number | null;
  reason?: string | null;
  status?: string;
  approval_status?: string;
  student_profile_id?: string;
  created_at?: string;
  // v10 부분해지 — useMyPageOrders.ts 와 동일 이유(그쪽 주석 참고).
  quote?: unknown;
  order_item_ids?: number[] | null;
  terms_version?: string;
  account_parent_named?: boolean;
  // 닫힌 주문에 들어온 가상계좌 입금의 시스템 신청인데 환불계좌가 없다(GET /api/mypage/orders 가 판정).
  needs_refund_account?: boolean;
  can_reapply?: boolean;
};

type ParentPaymentsTabProps = {
  orders?: Order[];
  refunds?: Refund[];
  // 결제 내역 읽기 실패. 켜지면 빈 내역 안내 대신 오류 안내를 그린다.
  loadError?: boolean;
  // 상위(MyPage)가 가진 데이터(orders·refunds·탭 배지) 재조회 — 모달 액션 후
  // 아래 refreshAll 이 자체 pending 목록과 함께 호출한다.
  onRefresh?: () => void;
};

export default function ParentPaymentsTab({
  orders = [],
  refunds = [],
  loadError = false,
  onRefresh,
}: ParentPaymentsTabProps) {
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [refundOrder, setRefundOrder] = useState<Order | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [approvalRequest, setApprovalRequest] = useState<Refund | null>(null);
  const [accountRequest, setAccountRequest] = useState<Refund | null>(null);
  const [reapplyRequest, setReapplyRequest] = useState<Refund | null>(null);
  const [enrollmentRequest, setEnrollmentRequest] = useState<Order | null>(
    null,
  );

  // 세션은 AuthProvider(전역 단일 구독)에서 읽는다(명세 B-3 §4).
  const { userId: uid } = useAuth();
  const navigate = useNavigate();

  // 학부모가 본인 몫을 직접 결제한 주문(self, 대상이 학부모 본인)은 결제자가 학부모다. 자녀가 보낸 요청이 아니다.
  const isOwnOrder = (order: Order | null) =>
    order?.approval_method === "self" && order.student_profile_id === uid;

  // 결제 대기 주문은 상위(MyPage)가 내려주는 orders 에도 포함되어 있지만
  // (학생 화면이 필요로 함), 이 섹션은 여기서 직접 최신 상태로 다시 읽는다
  // (GET /api/mypage/pending-orders). historyOrders(아래)는 이 pending 주문과 안
  // 겹치도록 필터링한다. 읽기에 실패하면 이전 목록을 그대로 둔다.
  const pending = useQuery({
    queryKey: ["mypage", "pending-orders", uid],
    queryFn: ({ signal }) =>
      api.get("mypage/pending-orders", { signal }).json(pendingOrdersResponse),
    enabled: !!uid,
    refetchOnWindowFocus: false,
  });
  // 상태 묶음 순, 같은 묶음은 신청일 최신순(소유자 결정 2026-12-10). 출처별 구역 순서는 그대로 두고 구역 안에서만 정렬한다.
  const pendingOrders = sortByStatusGroup(pending.data?.items ?? [], (o) =>
    resolvePendingOrderStatus(o, "parent"),
  );

  // 자녀 이름은 GET /api/mypage/children(fn_parent_children, sql/73)으로만 얻을 수 있다.
  const children = useMyChildren(!!uid);
  const nameById: Record<string, string> = {};
  for (const child of children.data?.items ?? [])
    nameById[child.student_profile_id] = child.student_name ?? "";

  const reloadPending = pending.refetch;
  const reloadChildren = children.refetch;

  // 세 섹션(환불요청·결제 신청하기·지난 결제내역)은 데이터 출처가 갈린다 —
  // 1·3은 상위 orders/refunds, 2는 여기 pendingOrders. 어느 섹션의 액션이든
  // 다른 섹션의 상태(배지·목록·건수)를 바꿀 수 있으므로 항상 전부 다시 읽는다.
  const refreshAll = useCallback(() => {
    reloadPending();
    reloadChildren();
    onRefresh?.();
  }, [reloadPending, reloadChildren, onRefresh]);

  // 자녀가 보낸 환불 요청 — 학부모 본인 신청은 제약상 즉시 approved 라
  // 이 목록에 남지 않는다(refund_requests_parent_auto_approve_check).
  const refundRequests = sortByStatusGroup(
    refunds.filter((r) => r.approval_status === "requested"),
    () => "refund_approval_pending",
  );

  // 시스템이 만든 환불 신청(승인)에 학부모가 환불계좌를 넣어야 관리자가 처리한다(사용자 결정 2026-12-07). 할 일이라 맨 위에 둔다.
  const accountRequests = sortByStatusGroup(
    refunds.filter((r) => r.needs_refund_account),
    () => "refund_approval_pending",
  );

  // 반려한 자동 취소 신청도 할 일이라 같은 구역에 둔다(REV-02#1).
  const reapplyRequests = sortByStatusGroup(
    refunds.filter((r) => r.can_reapply),
    () => "refund_approval_pending",
  );

  const historyOrders = sortByStatusGroup(
    orders.filter((o) => o.status !== "pending"),
    (o) => resolveParentOrderStatus(o, refunds),
  );

  function handleRequestRefund() {
    const target = detailOrder;
    setDetailOrder(null);
    if (target?.is_fake_entitlement) return;
    setRefundOrder(target);
  }

  function handleViewReceipt() {
    const target = detailOrder;
    setDetailOrder(null);
    setReceiptOrder(target);
  }

  const rows = [
    ...accountRequests.map((r) => ({
      key: `account-${r.id}`,
      kind: "account" as const,
      ...(r.order_id !== undefined && { idFull: r.order_id }),
      idText: formatOrderId(r.order_id),
      dateText: formatApprovedAt(r.created_at),
      productText: r.order_name || "",
      amountText: formatKRW(r.gross_amount || r.amount),
      raw: r,
    })),
    ...reapplyRequests.map((r) => ({
      key: `reapply-${r.id}`,
      kind: "reapply" as const,
      ...(r.order_id !== undefined && { idFull: r.order_id }),
      idText: formatOrderId(r.order_id),
      dateText: formatApprovedAt(r.created_at),
      productText: r.order_name || "",
      amountText: formatKRW(r.gross_amount || r.amount),
      raw: r,
    })),
    ...refundRequests.map((r) => ({
      key: `refund-${r.id}`,
      kind: "refund" as const,
      // idFull은 optional(exactOptionalPropertyTypes) — order_id 없으면 키 자체를
      // 생략한다. PaymentTable이 `idFull || idText`로 폴백하므로 동작은 동일하다.
      ...(r.order_id !== undefined && { idFull: r.order_id }),
      idText: formatOrderId(r.order_id),
      dateText: formatApprovedAt(r.created_at),
      // 부분해지 신청이면 대상 항목명만 나열한다 — order_name(전체 주문
      // 상품명)을 그대로 쓰면 환불 대상이 아닌 항목까지 포함된 것처럼
      // 보인다.
      productText:
        (refundTargetNames(r) || r.order_name || "") +
        (r.account_parent_named ? " (학부모 명의 계좌)" : ""),
      amountText: formatKRW(r.gross_amount || r.amount),
      raw: r,
    })),
    ...pendingOrders.map((o) => {
      // student_profile_id가 없으면 nameById 조회를 건너뛴다(PaymentTableRow는
      // productText가 필수라 undefined 대신 order_name/빈 문자열로 폴백한다).
      const childName = o.student_profile_id
        ? nameById[o.student_profile_id]
        : undefined;
      return {
        key: `pending-${o.id}`,
        kind: "pending" as const,
        idFull: o.id,
        idText: formatOrderId(o.id),
        dateText: formatApprovedAt(o.created_at),
        productText: childName
          ? `${childName} · ${formatProductNames(o)}`
          : formatProductNames(o),
        amountText: formatKRW(o.amount),
        raw: o,
      };
    }),
    ...historyOrders.map((o) => ({
      key: `order-${o.id}`,
      kind: "history" as const,
      idFull: o.id,
      idText: formatOrderId(o.id),
      dateText: formatOrderListDate(o),
      productText: formatProductNames(o),
      amountText: formatKRW(o.amount),
      ...(o.is_fake_entitlement && { note: "(개발용)" }),
      raw: o,
    })),
  ];

  return (
    <div className="flex flex-col gap-18">
      <section>
        <h2 className="text-[1.5rem] font-semibold leading-[1.3] tracking-[-0.03rem] text-ink">
          지난 결제내역
        </h2>
        {loadError && <PaymentsLoadError />}
        {!(loadError && rows.length === 0) && (
          <PaymentTable
            headers={TABLE_HEADERS}
            emptyText="결제 내역이 없습니다."
            rows={rows}
            onSelect={(row) => {
              if (row.kind === "account") setAccountRequest(row.raw as Refund);
              else if (row.kind === "reapply")
                setReapplyRequest(row.raw as Refund);
              else if (row.kind === "refund")
                setApprovalRequest(row.raw as Refund);
              else if (row.kind === "pending") {
                const pendingOrder = row.raw as Order;
                // 본인 주문은 반려할 요청이 없다. 바로 결제 화면으로 간다.
                if (isOwnOrder(pendingOrder)) {
                  // 프리미엄 사이트에는 결제 화면이 없어 상세만 연다(COM-019).
                  if (site.features.premiumSite) setDetailOrder(pendingOrder);
                  else navigate(`/checkout?order=${pendingOrder.id}`);
                } else setEnrollmentRequest(pendingOrder);
              } else setDetailOrder(row.raw as Order);
            }}
            renderStatus={(row) => {
              // 신규 카피, 위닝 확인 필요.
              if (row.kind === "account")
                return (
                  <PaymentStatusBadge
                    status="refund_approval_pending"
                    label="환불계좌 입력 필요"
                  />
                );
              if (row.kind === "reapply")
                return (
                  <PaymentStatusBadge
                    status="refund_approval_pending"
                    label="환불 다시 신청 가능"
                  />
                );
              if (row.kind === "refund")
                return <PaymentStatusBadge status="refund_approval_pending" />;
              if (row.kind === "pending")
                return (
                  <PaymentStatusBadge
                    status={resolvePendingOrderStatus(
                      row.raw as Order,
                      "parent",
                    )}
                  />
                );
              return (
                <PaymentStatusBadge
                  status={resolveParentOrderStatus(row.raw as Order, refunds)}
                />
              );
            }}
          />
        )}
      </section>

      <PaymentDetailModal
        open={!!detailOrder}
        order={detailOrder}
        // status는 optional(exactOptionalPropertyTypes) — detailOrder가 없으면
        // 컴포넌트가 `!order`로 조기 리턴하므로 status는 어차피 안 쓰인다. 키 생략으로
        // 대체(동작 동일).
        {...(detailOrder && {
          status: resolveParentOrderStatus(detailOrder, refunds),
        })}
        onClose={() => setDetailOrder(null)}
        onRequestRefund={handleRequestRefund}
        onViewReceipt={handleViewReceipt}
      />

      <ReceiptModal
        open={!!receiptOrder}
        order={receiptOrder}
        onClose={() => setReceiptOrder(null)}
      />

      <RefundRequestModal
        open={!!refundOrder}
        order={refundOrder}
        payerIsParent={isOwnOrder(refundOrder)}
        onClose={() => setRefundOrder(null)}
        onSubmitted={() => {
          setRefundOrder(null);
          setNoticeOpen(true);
          refreshAll();
        }}
        onStaleData={refreshAll}
      />

      <RefundNoticeModal
        open={noticeOpen}
        onClose={() => setNoticeOpen(false)}
      />

      <EnrollmentRequestModal
        open={!!enrollmentRequest}
        order={enrollmentRequest}
        childName={
          enrollmentRequest?.student_profile_id
            ? nameById[enrollmentRequest.student_profile_id] || ""
            : ""
        }
        onClose={() => setEnrollmentRequest(null)}
        onRejected={() => {
          setEnrollmentRequest(null);
          refreshAll();
        }}
      />

      <RefundAccountModal
        open={!!accountRequest}
        request={accountRequest}
        studentPaid={
          accountRequest
            ? orders.find((o) => o.id === accountRequest.order_id)
                ?.approval_method === "consent_only"
            : false
        }
        onClose={() => setAccountRequest(null)}
        onSaved={() => {
          setAccountRequest(null);
          refreshAll();
        }}
      />

      <RefundReapplyModal
        request={reapplyRequest}
        onClose={() => setReapplyRequest(null)}
        onSaved={() => {
          setReapplyRequest(null);
          refreshAll();
        }}
      />

      <RefundApprovalModal
        open={!!approvalRequest}
        request={approvalRequest}
        // 환불 신청(refund_requests)에는 결제수단 정보가 없다 — 그 주문
        // (orders)에서 가상계좌 여부·환불계좌 프리필값을 찾아 내려준다.
        virtualAccount={
          approvalRequest
            ? (orders.find((o) => o.id === approvalRequest.order_id)
                ?.virtual_account ?? null)
            : null
        }
        studentPaid={
          approvalRequest
            ? orders.find((o) => o.id === approvalRequest.order_id)
                ?.approval_method === "consent_only"
            : false
        }
        childName={
          approvalRequest?.student_profile_id
            ? nameById[approvalRequest.student_profile_id] || ""
            : ""
        }
        onClose={() => setApprovalRequest(null)}
        onResponded={() => {
          setApprovalRequest(null);
          refreshAll();
        }}
      />
    </div>
  );
}
