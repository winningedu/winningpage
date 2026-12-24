interface TotalCountProps {
  /** 걸러진 뒤 표에 보이는 줄 수. 불러오기 전에는 이 줄을 그리지 않는다. */
  count: number;
}

// 표 위의 "전체 N건" 줄. 정산, 상품 목록, 조정과 취소 명단이 같이 쓴다.
export function TotalCount({ count }: TotalCountProps) {
  return (
    <p className="mb-2 text-sm font-medium text-muted-foreground">
      전체 <span className="text-primary">{count.toLocaleString()}</span>건
    </p>
  );
}
