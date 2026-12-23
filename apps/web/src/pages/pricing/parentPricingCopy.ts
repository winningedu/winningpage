import { CHECKOUT_CODE } from "@winning/shared/checkout/codes.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { TIME_ZONE_REQUIRED_TEXT } from "@/pages/checkout/CheckoutShared";

// 학부모가 본인 몫으로 직접 결제할 수 있는 서비스(service_key). 자녀 몫은 학생이 살 수 있는 모든 상품이다.
export const PARENT_SELF_SERVICE_KEYS = ["diagnose", "growth"];

const PURCHASE_FAIL_TEXT =
  "결제 요청을 만들지 못했어요. 잠시 후 다시 시도해 주세요.";
const CHILD_NOT_LINKED_TEXT =
  "연결이 확인되지 않은 자녀예요. 마이페이지에서 연결 상태를 확인해 주세요.";
const PRODUCT_NOT_ALLOWED_TEXT =
  "선택한 상품은 결제할 수 없어요. 상품을 다시 골라 주세요.";
const COUPON_NOT_ALLOWED_TEXT =
  "선택한 쿠폰은 사용할 수 없어요. 쿠폰을 다시 골라 주세요.";

// 학부모 직접 결제(POST /api/checkout/parent-purchase)의 problem code 를 화면 문구로 옮긴다. 서버 원문(detail)은 노출하지 않는다.
export function purchaseErrorText(code: string) {
  if (code === CHECKOUT_CODE.CHILD_NOT_LINKED) return CHILD_NOT_LINKED_TEXT;
  if (code === CHECKOUT_CODE.PURCHASE_PRODUCT_NOT_ALLOWED)
    return PRODUCT_NOT_ALLOWED_TEXT;
  if (code === CHECKOUT_CODE.PURCHASE_COUPON_NOT_ALLOWED)
    return COUPON_NOT_ALLOWED_TEXT;
  if (code === PROBLEM_CODE.TIME_ZONE_REQUIRED) return TIME_ZONE_REQUIRED_TEXT;
  return PURCHASE_FAIL_TEXT;
}
