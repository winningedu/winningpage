import { Input } from "@/components/ui/input";

interface RevenueDetailFiltersProps {
  keyword: string;
  onKeywordChange: (keyword: string) => void;
}

// REV-01#15 상세 목록의 검색과 필터.
export default function RevenueDetailFilters({
  keyword,
  onKeywordChange,
}: RevenueDetailFiltersProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 bg-white px-6 py-3 shadow-sm">
      <Input
        type="search"
        aria-label="상세 검색"
        placeholder="수강자명, 주문번호, 승인번호, 프로그램명"
        className="w-80 max-w-full"
        value={keyword}
        onChange={(event) => onKeywordChange(event.target.value)}
      />
    </div>
  );
}
