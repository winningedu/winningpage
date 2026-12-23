import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { paymentAgreementQuery } from "@/pages/checkout/api";

// 결제 약관 동의(sql/78) — user_term_agreements 원장. null=조회 중.
// 재구매·다른 자녀 결제처럼 이미 동의 이력이 있으면 화면에서 이 섹션을
// 아예 건너뛴다(매 결제마다 다시 체크하게 하지 않는다 — 원장은 "이 회원이
// 이 문서에 동의했는가"를 표현하지 결제 건별 동의가 아니다).
//
// 3문서(refund_notice/payment_terms/payment_consent) 전부 agreed=true 일 때만
// 건너뛴다. 서버가 호출자 토큰으로 읽어(RLS user_term_agreements own read)
// 본인 행만 판정한다. 읽기가 실패하면 false 로 두어 동의를 다시 받는다.
export function usePaymentAgreementHistory() {
  const query = useQuery(paymentAgreementQuery());
  if (query.error) {
    console.warn("결제 약관 동의 상태 조회 실패:", query.error.message);
  }
  // 이 화면에서 방금 동의를 기록했으면 그 값이 읽은 값보다 앞선다.
  const [recorded, setPaymentAgreed] = useState<boolean | null>(null);

  const paymentAgreed =
    recorded ??
    (query.isPending ? null : query.isError ? false : query.data.agreed);
  return [paymentAgreed, setPaymentAgreed] as const;
}
