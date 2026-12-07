// 결제 화면 서버 호출의 problem code. 서버(api/_routes/checkout)가 내고 브라우저(src/pages/checkout)가 ApiError.code 로 비교한다.

export const CHECKOUT_CODE = {
  ORDER_NOT_FOUND: "ORDER_NOT_FOUND",
} as const;
