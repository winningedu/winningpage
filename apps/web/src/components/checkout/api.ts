// 결제 완료 화면과 주문 상세가 함께 쓰는 계약 내용 조회(/api/checkout/order-contract). 응답은 packages/shared/checkout 의 zod 스키마로 읽는다.

import { queryOptions } from "@tanstack/react-query";
import { orderContractResponse } from "@winning/shared/checkout/order-contract.js";
import { api } from "@/lib/http/client";

/** 주문 한 건의 계약 내용. 화면을 열 때마다 새로 읽는다. */
export function orderContractQuery(orderId: string) {
  return queryOptions({
    queryKey: ["checkout", "order-contract", orderId],
    queryFn: ({ signal }) =>
      api
        .get("checkout/order-contract", { searchParams: { orderId }, signal })
        .json(orderContractResponse),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}
