// 계약 내용 조회 계약. GET /api/checkout/order-contract?orderId= 의 요청, 응답 스키마.
// 결제 완료 화면과 주문 상세가 같은 블록으로 보여 주는 값만 싣는다. 값을 못 읽은 칸은 null 이고 화면은 그 칸을 그리지 않는다.

import { z } from "zod";

export const orderContractQuery = z.object({ orderId: z.string().min(1) });

export const orderContractResponse = z.looseObject({
  orderId: z.string(),
  productNames: z.array(z.string()),
  /** 결제가 확정된 주문의 결제 금액. 결제하지 않은 학생에게는 금액을 보이지 않는 정책이라 null 이다. */
  paidAmount: z.number().nullable(),
  paidAt: z.string().nullable(),
  /** 이 주문의 이용 권한 기록마다 서비스 이름과 기간. 패키지 구성은 서로 다른 날에 끝날 수 있다. expiresAt 은 배타 상한이고, 끝이 없으면 null 이다. */
  usagePeriods: z.array(
    z.object({
      name: z.string(),
      startsAt: z.string(),
      expiresAt: z.string().nullable(),
    }),
  ),
  payerName: z.string().nullable(),
  /** 결제자가 결제 시점에 동의한 결제 약관 버전과 그 판의 본문. 본문이 저장되지 않은 판이면 content 는 null 이고 화면은 링크를 그리지 않는다. */
  terms: z
    .object({
      version: z.string(),
      title: z.string(),
      content: z.string().nullable(),
    })
    .nullable(),
});
