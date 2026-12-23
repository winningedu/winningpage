// 결제 화면 서버 호출의 problem code. 서버(apps/api/_routes/checkout)가 내고 브라우저(apps/web/src/pages/checkout, apps/web/src/components/mypage/parent)가 ApiError.code 로 비교한다.
// 수락, 반려, 상품 변경 RPC 가 raise 하는 SQLSTATE(WC021 WC051 주문 없음, WC022 WC052 학부모 아님, WC023 WC040 WC053 이미 처리됨, WC025 반려 사유 필수, WC060 학생이 결제 중이라 반려와 상품 변경 불가, WC044 학생이 만 14세 미만이거나 생년월일이 없어 동의만 불가, WC162 동의만 함 폐지)를 옮긴 것이다.

export const CHECKOUT_CODE = {
  ORDER_NOT_FOUND: "ORDER_NOT_FOUND",
  NOT_ORDER_PARENT: "NOT_ORDER_PARENT",
  ORDER_NOT_PENDING: "ORDER_NOT_PENDING",
  REJECT_REASON_REQUIRED: "REJECT_REASON_REQUIRED",
  PARENT_LINK_REMOVED: "PARENT_LINK_REMOVED",
  PAYMENT_IN_PROGRESS: "PAYMENT_IN_PROGRESS",
  STUDENT_AGE_NOT_ELIGIBLE: "STUDENT_AGE_NOT_ELIGIBLE",
  CONSENT_CLOSED: "CONSENT_CLOSED",
  CHILD_NOT_LINKED: "CHILD_NOT_LINKED",
  PURCHASE_PRODUCT_NOT_ALLOWED: "PURCHASE_PRODUCT_NOT_ALLOWED",
  PURCHASE_COUPON_NOT_ALLOWED: "PURCHASE_COUPON_NOT_ALLOWED",
} as const;
