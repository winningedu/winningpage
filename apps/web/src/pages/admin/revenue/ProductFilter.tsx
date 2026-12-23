import type { RevenueServices } from "@winning/shared/revenue/services.js";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

interface ProductFilterProps {
  services: RevenueServices["items"];
  /** 조회한 매출 줄에 있는 분류. */
  presentKeys: ReadonlySet<string | null>;
  /** 고른 분류. 빈 문자열은 전체다. */
  value: string;
  onChange: (serviceKey: string) => void;
}

// REV-01#3 "상품별" 드롭다운. 매출/환불 관리 화면 전체를 거른다.
export default function ProductFilter({
  services,
  presentKeys,
  value,
  onChange,
}: ProductFilterProps) {
  return (
    <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
      <span aria-hidden="true">상품별</span>
      <NativeSelect
        aria-label="상품별"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <NativeSelectOption value="">전체</NativeSelectOption>
        {services
          // 고른 분류는 기간을 바꿔 줄이 없어져도 남긴다.
          .filter(({ key }) => presentKeys.has(key) || key === value)
          .map(({ key, label }) => (
            <NativeSelectOption key={key} value={key}>
              {label}
            </NativeSelectOption>
          ))}
      </NativeSelect>
    </div>
  );
}
