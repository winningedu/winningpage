// 환불 신청 내역 메뉴 배지(REV-01#2). 상태가 접수, 검토중, 승인인 건수를 보이고 0이면 숨긴다. 눌러서 거르는 기능은 두지 않는다.

import { useQuery } from "@tanstack/react-query";
import { SidebarMenuBadge } from "@/components/ui/sidebar";
import { refundBadgeQuery } from "@/pages/admin/revenue/refundApi";

export default function RefundMenuBadge() {
  const { data: open } = useQuery(refundBadgeQuery);
  if (!open) return null;
  return (
    <SidebarMenuBadge>
      <span className="sr-only">{`처리할 환불 신청 ${open}건`}</span>
      <span aria-hidden="true">{open}</span>
    </SidebarMenuBadge>
  );
}
