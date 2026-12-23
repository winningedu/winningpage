// "일일 정산" 메뉴 배지(REV-01#2). 미마감 일자 수(플랫폼 시간대의 어제까지)를 보이고 0이면 숨긴다. 눌러서 거르는 기능은 두지 않는다.

import { useQuery } from "@tanstack/react-query";
import { SidebarMenuBadge } from "@/components/ui/sidebar";
import { settlementBadgeQuery } from "@/pages/admin/settlement/api";

export default function SettlementMenuBadge() {
  const { data: open } = useQuery(settlementBadgeQuery);
  if (!open) return null;
  return (
    <SidebarMenuBadge>
      <span className="sr-only">{`미마감 일일 정산 ${open}일`}</span>
      <span aria-hidden="true">{open}</span>
    </SidebarMenuBadge>
  );
}
