// 계약 내용 블록(OrderContractDetails)의 결제 약관 링크가 여는 화면. 최신 판(/payment-terms)이 아니라
// 이 주문의 결제자가 결제 전에 동의한 판의 본문을 보인다(사용자 결정 2026-12-07).
// 값은 계약 내용 조회(/api/checkout/order-contract)가 주문 읽기 권한(RLS) 아래에서 읽어 준다.
// 그 판의 본문이 저장되지 않았으면 다른 판으로 대신하지 않는다. 문구는 임시다.
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import TermsPageLayout, {
  TermsArticleBody,
} from "@/components/auth/TermsPageLayout";
import { orderContractQuery } from "@/components/checkout/api";

export default function OrderPaymentTerms() {
  const { orderId = "" } = useParams();
  const { data, isError } = useQuery(orderContractQuery(orderId));
  const terms = data?.terms ?? null;

  return (
    <TermsPageLayout
      pageTitle="결제 약관"
      title={terms ? `${terms.title} ${terms.version}` : ""}
    >
      {isError || (data && !terms?.content) ? (
        <p className="text-xs text-ink-sub">
          동의한 약관 본문을 찾을 수 없습니다.
        </p>
      ) : !terms ? (
        <p className="text-xs text-ink-sub">문서를 불러오는 중</p>
      ) : (
        <TermsArticleBody text={terms.content} />
      )}
    </TermsPageLayout>
  );
}
