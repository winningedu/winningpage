import { useQuery } from "@tanstack/react-query";
import {
  formatDate,
  formatDateTime,
  lastUsableDay,
} from "@winning/core/time/format.js";
import type { ReactNode } from "react";
import { orderContractQuery } from "@/components/checkout/api";

interface Row {
  label: string;
  value: ReactNode;
}

// 계약 내용 블록. 결제 완료 화면(PaymentSuccess)과 주문 상세(PaymentDetailModal, 학생 신청 내역과 학부모 결제 내역)가
// 같은 값을 같은 모양으로 보이도록 한 곳에 둔다. 값은 서버가 주문 읽기 권한(RLS) 아래에서 읽어 준다.
// 값이 없는 칸은 그리지 않고, 조회 중이거나 실패하면 블록 전체를 그리지 않는다(지어낸 값이 없다).
// 날짜와 시각은 브라우저 시간대로 보인다.

// 약관 본문이 아니라 규정이 어디 있는지만 알리는 안내다. 문구는 임시이고 승인 없이 바꿀 수 있다.
const WITHDRAWAL_NOTICE =
  "청약철회와 환불은 결제 약관의 환불 규정에 따라 처리됩니다.";

// 만료 시각은 배타 상한이라 마지막 이용일로 바꿔 보인다.
function usageText(period: { startsAt: string; expiresAt: string | null }) {
  const start = formatDate(period.startsAt);
  return period.expiresAt
    ? `${start} ~ ${lastUsableDay(period.expiresAt)}`
    : `${start}부터`;
}

export default function OrderContractDetails({ orderId }: { orderId: string }) {
  const { data } = useQuery(orderContractQuery(orderId));
  if (!data) return null;

  const rows: Row[] = [];
  if (data.productNames.length > 0)
    rows.push({ label: "상품", value: data.productNames.join(", ") });
  if (data.paidAmount !== null)
    rows.push({
      label: "결제 금액",
      value: `${data.paidAmount.toLocaleString("ko-KR")}원`,
    });
  if (data.paidAt)
    rows.push({ label: "결제 일시", value: formatDateTime(data.paidAt) });
  if (data.usagePeriods.length > 0) {
    // 서비스가 하나면 기간만, 여럿이면 서비스 이름과 함께 한 줄씩 보인다.
    const named = data.usagePeriods.length > 1;
    rows.push({
      label: "이용 기간",
      value: data.usagePeriods.map((period) => (
        <span key={`${period.name} ${period.startsAt}`} className="block">
          {named ? `${period.name} ${usageText(period)}` : usageText(period)}
        </span>
      )),
    });
  }
  if (data.payerName) rows.push({ label: "결제자", value: data.payerName });
  if (data.terms) {
    const text = `${data.terms.title} ${data.terms.version}`;
    rows.push({
      label: "결제 약관",
      // 링크는 결제자가 동의한 판의 본문을 여는 화면이다. 본문이 저장되지 않은 판이면 최신 판으로 대신하지 않고 링크를 그리지 않는다.
      value: data.terms.content ? (
        <a
          href={`/payment-terms/order/${encodeURIComponent(orderId)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          {text}
        </a>
      ) : (
        text
      ),
    });
  }

  return (
    <section className="py-3.75">
      <h3 className="text-[0.8125rem] font-semibold text-ink-sub">계약 내용</h3>
      <dl className="mt-2">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-start justify-between gap-4 border-b border-line/60 py-3"
          >
            <dt className="shrink-0 text-[0.875rem] text-ink-sub">
              {row.label}
            </dt>
            <dd className="break-all text-right text-[0.875rem] text-ink-strong">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[0.8125rem] text-ink-sub">{WITHDRAWAL_NOTICE}</p>
    </section>
  );
}
