import { useQuery } from "@tanstack/react-query";
import { pendingOrderCountResponse } from "@winning/shared/mypage/pending-order-count.js";
import { api } from "@/lib/http/client";
import type { SessionUser } from "@/pages/mypage/useMyPageProfile";

// 결제 대기 주문 건수, 주문 목록 조회는 paid/waiting_deposit 만 읽으므로
// pending 은 여기서 따로 센다(탭 배지 전용, 목록은 ParentPaymentsTab 이 읽는다).
// reload 는 결제 요청 반려 등 pending 건수가 바뀌는 액션 후 배지를 맞출 때 쓴다.
// 읽기에 실패하면 0 으로 둔다(배지만 비는 것이라 화면을 막지 않는다).
export function usePendingOrderCount(
  user: SessionUser | null,
  isParent: boolean,
) {
  const query = useQuery({
    queryKey: ["mypage", "pending-order-count", user?.id],
    queryFn: ({ signal }) =>
      api
        .get("mypage/pending-order-count", { signal })
        .json(pendingOrderCountResponse),
    enabled: !!user && isParent,
    refetchOnWindowFocus: false,
  });

  return {
    pendingOrderCount: query.data?.count ?? 0,
    reload: () => query.refetch(),
  };
}
