// 토스 시크릿 키가 테스트 키(test_ 로 시작)인지 본다. 테스트 키로 승인한 주문은
// orders.is_test_payment 로 표시되고, app_settings.test_payments_sandbox 가 켜진 곳에서는
// 이용권도 매출도 만들지 않는다(fn_finalize_paid_order).
export function isTossTestKey(secretKey: string): boolean {
  return secretKey.startsWith("test_");
}
