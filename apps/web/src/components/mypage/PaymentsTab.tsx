import { useState } from "react";
import { useNavigate } from "react-router";
import PaymentDetailModal from "@/components/mypage/PaymentDetailModal";
import PaymentStatusBadge from "@/components/mypage/PaymentStatusBadge";
import PaymentsLoadError from "@/components/mypage/PaymentsLoadError";
import PaymentTable from "@/components/mypage/PaymentTable";
import {
  formatOrderId,
  formatOrderListDate,
  formatProductNames,
  resolveOrderStatus,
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
import { useMyProfile, useStudentParent } from "@/lib/mypage/hooks";

// 학생 "신청 내역" 탭 — 확정 디자인 3967:3016(목록) / 3967:2757(빈 상태).
//
// ── 학부모 결제 내역과 형식 통일(2026-09-01, B안) ──
// 예전엔 학생 전용 표(열 라벨 신청번호/신청일/이용금액/상태, 상태 어휘 이용
// 중/학부모 결제대기/신청 취소/이용 완료)와 학생 전용 상세 모달
// (StudentRequestDetailModal)을 따로 뒀다. 사용자 확정으로 "형식만 통일,
// 금액 정책은 유지" — 표 열 라벨(주문번호/일시/상품/상태, 금액 열은 제외)과
// 상태 배지 어휘를 학부모(ParentPaymentsTab)와 완전히 같은 것으로 바꾸고,
// 상세 모달도 학부모 PaymentDetailModal을 asStudent 모드로 공유한다(그 안에서
// 금액 관련 행·금액 분해·영수증 버튼만 빠진다 — PaymentDetailModal.tsx 상단
// 주석 참고). 금액을 학생에게 노출하지 않는 원칙 자체는 그대로다(2026-08-13
// 확정) — 환불 금액도 여전히 학부모 확인 화면에서만 보여준다.
//
// 상태 판정은 resolveOrderStatus(paymentRows.ts)를 그대로 위임한다 —
// ParentPaymentsTab의 historyOrders와 정확히 같은 함수라 같은 주문이 두
// 화면에서 다른 배지로 보일 수 없다. order.status==='pending'(학부모 결제
// 대기, 아직 승인/거절 전)만 학생 고유 분기다 — resolveOrderStatus는 이
// 상태를 다루지 않는다(학부모 쪽도 그 상태는 별도 pendingOrders 섹션에서
// enrollment_requested/enrollment_approved로 배지를 단다).
//
// '이용 완료'(만료·소진) 판정 — B안 통일로 학생 배지에서는 더 이상 안
// 쓴다(파싱 시절과 달리 grants 원장으로 정확히 알 수 있게 됐지만, 통일 대상인
// 학부모 배지 자체가 이 구분을 안 한다). program_access_grants 원장 조회도
// 함께 걷어냈다 — 더 쓰는 곳이 없다.

const STUDENT_HEADERS = {
  id: "주문번호",
  date: "일시",
  product: "상품",
  status: "상태",
};

type Order = {
  id: string;
  order_name?: string | null;
  amount: number;
  created_at?: string;
  paid_at?: string | null;
  status?: string;
  status_word?: string;
  max_refund_amount?: number;
  approval_status?: string;
  approval_method?: string;
  reject_reason?: string | null;
  is_fake_entitlement?: boolean;
  order_items?: { name: string; product_id?: string | null }[];
};

type Refund = {
  // refund_requests.id는 bigint PK다(orders.id와 달리 uuid가 아니다).
  id: number;
  order_id?: string;
  order_name?: string | null;
  amount?: number;
  gross_amount?: number | null;
  status?: string;
  approval_status?: string;
  student_profile_id?: string;
  created_at?: string;
  // 이 보는 사람이 환불계좌를 넣어야 한다(GET /api/mypage/orders 가 판정).
  needs_refund_account?: boolean;
  account_rejected?: boolean;
  can_reapply?: boolean;
};

// 학생이 학부모 연결 없이 직접 만든 주문.
function isSelfOrder(order: Order | null) {
  return order?.approval_method === "self";
}

// 학부모 배지 상태 매핑 재사용(위 파일 상단 주석 참고). order.status==='pending'
// (아직 학부모 승인/거절 전, 결제 자체가 시작되지 않음)만 학생 고유 분기다.
function resolveStudentStatus(order: Order, refunds: Refund[]) {
  if (order.status === "pending") {
    return resolvePendingOrderStatus(order, "student");
  }
  return resolveOrderStatus(order, refunds);
}

type PaymentsTabProps = {
  orders?: Order[];
  refunds?: Refund[];
  // 결제 내역 읽기 실패. 켜지면 빈 상태 대신 오류 안내를 그린다.
  loadError?: boolean;
  onRefundSubmitted?: () => void;
};

export default function PaymentsTab({
  orders = [],
  refunds = [],
  loadError = false,
  onRefundSubmitted,
}: PaymentsTabProps) {
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [refundOrder, setRefundOrder] = useState<Order | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noticeAsStudent, setNoticeAsStudent] = useState(true);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [accountRequest, setAccountRequest] = useState<Refund | null>(null);
  const [reapplyRequest, setReapplyRequest] = useState<Refund | null>(null);
  const navigate = useNavigate();
  // 세션은 AuthProvider(전역 단일 구독)에서 읽는다(명세 B-3 §4).
  const { userId: uid } = useAuth();

  // 신청 상세 모달이 "신청자 / 결제담당"을 보여주려면 두 이름이 필요하다.
  // 본인 이름은 내 프로필(GET /api/mypage/profile)에서, 학부모 이름은
  // GET /api/mypage/student-parent(fn_student_parent, sql/77)에서 읽는다.
  // 학부모 행은 profiles_select_own 이 본인 행만 열어 주므로 직접 못 읽는다.
  // 두 읽기는 서로 독립이라 하나가 실패해도 다른 하나의 이름은 보인다.
  const profile = useMyProfile(!!uid);
  const studentParent = useStudentParent(!!uid);

  // 서버는 approved 를 먼저 정렬해 돌려준다, 첫 행만 쓴다.
  const names = {
    student: profile.data?.name || "",
    parent: studentParent.data?.items[0]?.parent_name || "",
  };

  // 환불계좌를 넣어야 하는 주문은 배지로 알리고 행을 누르면 입력 창을 연다(할 일이라 상세보다 먼저다).
  const accountRequestOf = (order: Order) =>
    refunds.find((r) => r.needs_refund_account && r.order_id === order.id);

  // 반려한 자동 취소 신청은 같은 방식으로 다시 신청 창을 연다(REV-02#1).
  const reapplyRequestOf = (order: Order) =>
    refunds.find((r) => r.can_reapply && r.order_id === order.id);

  const detailOrderStatus = detailOrder
    ? resolveStudentStatus(detailOrder, refunds)
    : undefined;

  return (
    <section>
      <h2 className="text-[1.5rem] font-semibold leading-[1.3] tracking-[-0.03rem] text-ink">
        신청 내역
      </h2>

      {loadError ? (
        <PaymentsLoadError />
      ) : (
        <PaymentTable
          headers={STUDENT_HEADERS}
          showAmount={false}
          emptyText="아직 신청한 서비스가 없어요"
          // 상태 묶음 순, 같은 묶음은 신청일 최신순. 서버는 신청일 최신순으로만 준다.
          rows={sortByStatusGroup(orders, (o) =>
            resolveStudentStatus(o, refunds),
          ).map((o) => ({
            key: o.id,
            idFull: o.id,
            idText: formatOrderId(o.id),
            // 결제한 주문은 결제 시각, 결제 전이거나 입금 대기는 신청 시각이다.
            dateText: formatOrderListDate(o),
            productText: formatProductNames(o),
            ...(o.is_fake_entitlement && { note: "(개발용)" }),
            raw: o,
          }))}
          onSelect={(row) => {
            const order = row.raw as Order;
            const account = accountRequestOf(order);
            if (account) {
              setAccountRequest(account);
              return;
            }
            const rejected = reapplyRequestOf(order);
            if (rejected) {
              setReapplyRequest(rejected);
              return;
            }
            // 학생이 결제할 주문(본인 주문, 학부모가 동의한 주문)은 학생 결제 화면으로 간다.
            // 프리미엄 사이트에는 결제 화면이 없어 상세만 연다(COM-019).
            if (
              !site.features.premiumSite &&
              order.status === "pending" &&
              (isSelfOrder(order) ||
                resolvePendingOrderStatus(order, "student") ===
                  "student_consent_pay")
            ) {
              navigate(`/checkout?order=${encodeURIComponent(order.id)}`);
              return;
            }
            setDetailOrder(order);
          }}
          renderStatus={(row) => {
            const order = row.raw as Order;
            const todoLabel = accountRequestOf(order)
              ? "환불계좌 입력 필요"
              : reapplyRequestOf(order)
                ? "환불 다시 신청 가능"
                : undefined;
            return todoLabel ? (
              <PaymentStatusBadge
                status="refund_approval_pending"
                label={todoLabel}
              />
            ) : (
              <PaymentStatusBadge
                status={resolveStudentStatus(order, refunds)}
              />
            );
          }}
        />
      )}

      <PaymentDetailModal
        open={!!detailOrder}
        order={detailOrder}
        // 본인 주문은 학생이 결제자라 결제자 화면(금액, 영수증, 바로 환불)을 쓴다.
        asStudent={!isSelfOrder(detailOrder)}
        onViewReceipt={() => {
          setReceiptOrder(detailOrder);
          setDetailOrder(null);
        }}
        studentName={names.student}
        parentName={names.parent}
        {...(detailOrderStatus && { status: detailOrderStatus })}
        onClose={() => setDetailOrder(null)}
        onRequestRefund={() => {
          const target = detailOrder;
          setDetailOrder(null);
          // 로컬 QA 가짜 이용권 주문은 실제 order_id가 DB에 없다 — 환불을
          // 걸면 존재하지 않는 order_id가 refund_requests에 저장된다
          // (ParentPaymentsTab.handleRequestRefund와 같은 가드).
          if (target?.is_fake_entitlement) return;
          setRefundOrder(target);
        }}
      />

      <RefundRequestModal
        open={!!refundOrder}
        order={refundOrder}
        // 학생 요청 모드 — 금액을 숨기고 문구를 "요청"으로 바꾼다(3967:3561). 본인 주문은 결제자 모드다.
        asStudent={!isSelfOrder(refundOrder)}
        parentName={names.parent}
        onClose={() => setRefundOrder(null)}
        onSubmitted={() => {
          setNoticeAsStudent(!isSelfOrder(refundOrder));
          setRefundOrder(null);
          setNoticeOpen(true);
          onRefundSubmitted?.();
        }}
        // onStaleData는 optional(exactOptionalPropertyTypes) — onRefundSubmitted가
        // undefined면 키 자체를 생략한다(동작 동일, onStaleData?.() 호출부가 처리).
        {...(onRefundSubmitted && { onStaleData: onRefundSubmitted })}
      />

      <ReceiptModal
        open={!!receiptOrder}
        order={receiptOrder}
        onClose={() => setReceiptOrder(null)}
      />

      <RefundAccountModal
        open={!!accountRequest}
        request={accountRequest}
        studentPaid={
          orders.find((o) => o.id === accountRequest?.order_id)
            ?.approval_method === "consent_only"
        }
        onClose={() => setAccountRequest(null)}
        onSaved={() => {
          setAccountRequest(null);
          onRefundSubmitted?.();
        }}
      />

      <RefundReapplyModal
        request={reapplyRequest}
        onClose={() => setReapplyRequest(null)}
        onSaved={() => {
          setReapplyRequest(null);
          onRefundSubmitted?.();
        }}
      />

      <RefundNoticeModal
        open={noticeOpen}
        asStudent={noticeAsStudent}
        parentName={names.parent}
        onClose={() => setNoticeOpen(false)}
      />
    </section>
  );
}
