import { useQuery } from "@tanstack/react-query";
import { lastUsableDay } from "@winning/core/time/format.js";
import { entitlementPreviewQuery } from "@/pages/checkout/api";

interface Props {
  orderId: string;
  /** 주문의 상품을 바꿔 고른 때의 상품 id. 주문 그대로면 넘기지 않는다. */
  productIds?: string[] | undefined;
}

// 결제 전에 서비스마다 마지막 이용일을 보인다(PRD-04#5.6, 10.6). 날짜는 부여와 같은 서버 규칙이 낸다.
// 못 읽어도 결제는 막지 않는다.
export default function EntitlementLastDays({ orderId, productIds }: Props) {
  const query = useQuery(entitlementPreviewQuery(orderId, productIds));

  if (query.isError) {
    return (
      <p className="mt-3 text-[0.75rem] font-medium leading-[1.4] text-error">
        이용 기간을 불러오지 못했어요.
      </p>
    );
  }
  if (!query.data || query.data.items.length === 0) return null;

  return (
    <div className="mt-3 rounded-xl bg-surface-04 px-4 py-3 text-[0.875rem] leading-relaxed text-ink">
      <p className="text-ink-sub">오늘 결제하면 이 날짜까지 쓸 수 있어요.</p>
      <ul className="mt-1">
        {query.data.items.map((item) => (
          <li
            key={`${item.name} ${item.expiresAt}`}
            className="flex justify-between gap-3"
          >
            <span>{item.name}</span>
            <span className="font-medium">
              {lastUsableDay(item.expiresAt)}까지
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
