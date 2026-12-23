import { SETTLEMENT_STATUSES } from "@winning/shared/revenue/contract.js";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

// 결제일 기간(YYYY-MM-DD). 빈 문자열은 그쪽 끝을 걸지 않는다.
export interface PaidRange {
  paidFrom: string;
  paidTo: string;
}

interface RevenueDetailFiltersProps {
  keyword: string;
  onKeywordChange: (keyword: string) => void;
  /** 고른 정산상태. 빈 문자열은 전체다. */
  settlement: string;
  onSettlementChange: (settlement: string) => void;
  paidRange: PaidRange;
  onSearch: (paidRange: PaidRange) => void;
  onReset: () => void;
}

// REV-01#15 상세 목록의 검색과 필터.
export default function RevenueDetailFilters({
  keyword,
  onKeywordChange,
  settlement,
  onSettlementChange,
  paidRange,
  onSearch,
  onReset,
}: RevenueDetailFiltersProps) {
  // 날짜는 "조회"를 눌러야 걸린다(REV-01#15).
  const [draft, setDraft] = useState(paidRange);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="search"
        aria-label="상세 검색"
        placeholder="수강자명, 주문번호, 승인번호, 프로그램명"
        className="h-9 w-full sm:w-80"
        value={keyword}
        onChange={(event) => onKeywordChange(event.target.value)}
      />
      <NativeSelect
        aria-label="정산상태"
        className="[&>select]:h-9"
        value={settlement}
        onChange={(event) => onSettlementChange(event.target.value)}
      >
        <NativeSelectOption value="">전체</NativeSelectOption>
        {SETTLEMENT_STATUSES.map((status) => (
          <NativeSelectOption key={status} value={status}>
            {status}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <span className="text-sm text-muted-foreground">결제일</span>
      <Input
        type="date"
        aria-label="결제일 시작일"
        className="h-9 w-full sm:w-40"
        value={draft.paidFrom}
        onChange={(event) =>
          setDraft({ ...draft, paidFrom: event.target.value })
        }
      />
      <Input
        type="date"
        aria-label="결제일 종료일"
        className="h-9 w-full sm:w-40"
        value={draft.paidTo}
        onChange={(event) => setDraft({ ...draft, paidTo: event.target.value })}
      />
      <Button
        type="button"
        variant="outline"
        size="lg"
        onClick={() => onSearch(draft)}
      >
        조회
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="lg"
        onClick={() => {
          setDraft({ paidFrom: "", paidTo: "" });
          onReset();
        }}
      >
        필터 초기화
      </Button>
    </div>
  );
}
