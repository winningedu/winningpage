// 환불 처리 대장 메뉴 배지(REV-01#2). 현금처리중인 대장 건수를 보이고 0이면 숨긴다. 눌러서 거르는 기능은 두지 않는다.

import { useQuery } from "@tanstack/react-query";
import { SidebarMenuBadge } from "@/components/ui/sidebar";
import { refundLedgerBadgeQuery } from "@/pages/admin/revenue/refundApi";

export default function RefundLedgerMenuBadge() {
  const { data: open } = useQuery(refundLedgerBadgeQuery);
  if (!open) return null;
  return (
    <SidebarMenuBadge>
      <span className="sr-only">{`현금처리중 환불 ${open}건`}</span>
      <span aria-hidden="true">{open}</span>
    </SidebarMenuBadge>
  );
}
