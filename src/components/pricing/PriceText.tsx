import { formatKRW } from "@/data/pricingCatalog";

interface PriceTextProps {
  amount: number;
  className?: string;
}

/** 정가 취소선. 화면낭독기는 취소선을 읽지 않아 숨은 라벨을 둔다. */
export function ListPrice({ amount, className }: PriceTextProps) {
  return (
    <s className={className}>
      <span className="sr-only">정가 </span>
      {formatKRW(amount)}
    </s>
  );
}

/** 판매가. 숨은 라벨을 앞에 둔다. */
export function SalePrice({ amount, className }: PriceTextProps) {
  return (
    <span className={className}>
      <span className="sr-only">판매가 </span>
      {formatKRW(amount)}
    </span>
  );
}
