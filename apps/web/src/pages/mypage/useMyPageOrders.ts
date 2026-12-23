import { useQuery } from "@tanstack/react-query";
import {
  type MyOrder,
  myOrdersResponse,
} from "@winning/shared/mypage/orders.js";
import {
  FAKE_ENTITLEMENT_ENABLED,
  getMockPaidOrders,
  type MockPaidOrder,
} from "@/lib/entitlement";
import { api } from "@/lib/http/client";
import type { SessionUser } from "@/pages/mypage/useMyPageProfile";

// 결제 내역 한 건. 칸의 정본은 packages/shared/mypage/orders.ts 계약이고, 로컬 QA 가짜 이용권 주문만 표시 칸을 더한다.
interface Order extends MyOrder {
  is_fake_entitlement?: boolean;
}

// 결제 내역 + 환불 신청 내역. user가 정해지면 서버 경로(GET /api/mypage/orders) 한 번으로 두 목록을 읽고,
// reload는 결제/환불 관련 액션(환불 신청, 환불 응답 등) 후 두 목록을 함께 다시 불러올 때 쓴다,
// 환불만 갱신하면 지난 결제내역의 상태 배지·주문 상태가 stale 로 남는다.
// 읽기에 실패하면 목록은 비고 loadError 가 켜진다. 화면은 빈 상태 대신 오류 안내를 보여야 한다.
// 조회 조건(쌍 구조 두 축, 상태 목록, 정렬)은 서버 apps/api/_routes/mypage/orders.ts 에 있다.
export function useMyPageOrders(user: SessionUser | null) {
  const query = useQuery({
    queryKey: ["mypage", "orders", user?.id],
    queryFn: ({ signal }) =>
      api.get("mypage/orders", { signal }).json(myOrdersResponse),
    enabled: !!user,
    refetchOnWindowFocus: false,
  });

  const fetched = query.data?.orders ?? [];

  // 로컬 QA 전용: 이용권을 보유한 것으로 가정하는 가짜 결제 내역을 실제 조회 결과
  // 앞에 합친다. "신청 내역"(PaymentsTab) 등 orders를 그대로 쓰는 화면에는 보이지만,
  // "나의 서비스"(MyServicesTab)는 2026-09-01부터 orders가 아니라 program_access_grants
  // 원장을 읽으므로 이 가짜 주문으로는 카드가 뜨지 않는다(실제 grant가 있어야
  // 뜬다), 로컬에서 이 탭을 확인하려면 실제 결제, 부여를 거쳐야 한다. 환불 신청 선택
  // 목록에서는 반드시 제외해야 한다(PaymentsTab의 refundableOrders 필터 참고), 가짜
  // 주문에 환불을 걸면 실제 refund_requests 행이 DB에 생겨 데이터가 오염된다.
  let orders: (Order | MockPaidOrder)[] = fetched;
  if (FAKE_ENTITLEMENT_ENABLED) {
    console.info(
      "[entitlement] 로컬 가짜 이용권 주문을 마이페이지에 표시합니다.",
    );
    orders = [...getMockPaidOrders(), ...fetched];
  }

  return {
    orders,
    refunds: query.data?.refunds ?? [],
    loadError: query.isError,
    reload: () => query.refetch(),
  };
}
