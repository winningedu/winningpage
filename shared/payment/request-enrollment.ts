// 학생 결제 요청(수강신청) 계약. POST /api/request-enrollment 의 요청, 응답 스키마, problem code, 한도.
// selfPurchase 가 아니면 요청만 만들고 학부모가 마이페이지에서 수락(쿠폰 적용)해야 실제 결제로 이어진다.
// selfPurchase 면 학부모 없는 주문을 만들고 학생이 바로 결제한다(만 14세 이상).
// 본문의 학부모 id, 금액류는 받지 않는다. 학부모는 서버가 연결(parent_child_links)로 다시 찾고 금액은 상품을 다시 읽어 계산한다.
// 수량: 일반 상품은 1 고정, 추가 이용권(addon_only)만 1 이상 ADDON_MAX_QUANTITY 이하다. 같은 상품 id 를 두 번 보내면 거부한다.

import { z } from "zod";

export const REQUEST_ENROLLMENT_CODE = {
  NO_ITEMS_SELECTED: "NO_ITEMS_SELECTED",
  INVALID_QUANTITY: "INVALID_QUANTITY",
  DUPLICATE_PRODUCT: "DUPLICATE_PRODUCT",
  STUDENT_ONLY: "STUDENT_ONLY",
  NO_LINKED_PARENT: "NO_LINKED_PARENT",
  DUPLICATE_OPEN_REQUEST: "DUPLICATE_OPEN_REQUEST",
  ADDON_REQUIRES_LIVE_GRANT: "ADDON_REQUIRES_LIVE_GRANT",
  PRODUCT_NOT_ORDERABLE: "PRODUCT_NOT_ORDERABLE",
  PRODUCTS_LOAD_FAILED: "PRODUCTS_LOAD_FAILED",
  INVALID_AMOUNT: "INVALID_AMOUNT",
  STUDENT_AGE_NOT_ELIGIBLE: "STUDENT_AGE_NOT_ELIGIBLE",
  ENROLLMENT_REQUEST_FAILED: "ENROLLMENT_REQUEST_FAILED",
} as const;

export const ADDON_MAX_QUANTITY = 10;

// id 와 quantity 의 모양 검사는 라우트가 이전과 같은 문구로 한다(NO_ITEMS_SELECTED, INVALID_QUANTITY, DUPLICATE_PRODUCT).
export const requestEnrollmentBody = z.looseObject({
  items: z
    .array(
      z.looseObject({
        id: z.unknown().optional(),
        quantity: z.unknown().optional(),
      }),
    )
    .optional(),
  /** 만 14세 이상 학생의 본인 결제 주문. 학부모 연결 없이 만들고, 나이는 서버가 확인한다. */
  selfPurchase: z.boolean().optional(),
});

export const requestEnrollmentResponse = z.object({
  orderId: z.string(),
  orderName: z.string(),
  listAmount: z.number(),
  discountAmount: z.number(),
  amount: z.number(),
  /** 연결된 학부모 이름. 본인 결제 주문이거나 이름 조회가 실패하면 null 이다. */
  parentName: z.string().nullable(),
});
