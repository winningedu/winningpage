// 학부모 직접 결제 계약. POST /api/checkout/parent-purchase 의 요청, 응답 스키마.
// 학부모가 요금 화면에서 이용자를 고르고(본인 또는 승인된 연결 자녀) 학생 요청 없이 바로 결제할 주문을 만든다.
// userId 가 호출자 본인이면 본인 구매 주문(학습진단과 성장설계만, 쿠폰 없음), 연결 자녀면 자녀용 주문(쿠폰 가능)이다.
// 금액과 연결, 상품 허용 여부는 서버가 다시 읽어 판정한다. 오류 problem code 는 packages/shared/checkout/codes.ts 다.

import { z } from "zod";

export const parentPurchaseBody = z.object({
  userId: z.string().min(1),
  items: z.array(
    z.object({
      id: z.string().min(1),
      quantity: z.number().int().optional(),
    }),
  ),
  couponIds: z.array(z.string().min(1)).optional(),
});

export const parentPurchaseResponse = z.object({
  orderId: z.string(),
  orderName: z.string(),
  listAmount: z.number(),
  discountAmount: z.number(),
  amount: z.number(),
});
