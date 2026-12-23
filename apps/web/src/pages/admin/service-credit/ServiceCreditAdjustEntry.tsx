import type { ComponentProps } from "react";
import { site } from "@/config/site";
import ServiceCreditAdjustAdmin from "@/pages/admin/service-credit/ServiceCreditAdjustAdmin";
import StudentUsageAdmin from "@/pages/admin/tenants/StudentUsageAdmin";

// 서비스이용횟수조정 메뉴의 사이트별 화면. 기관 계약으로 관리하는 사이트는 위닝 이용권(게이트가 보지 않는다,
// 결정 98.13) 대신 기관 이용 한도를 조정하고, 아니면 개인 이용권 조정 화면이다(hqTenantAdmin 과는 별개다).
export default function ServiceCreditAdjustEntry(
  props: ComponentProps<typeof ServiceCreditAdjustAdmin>,
) {
  return site.features.tenantServiceGate ? (
    <StudentUsageAdmin />
  ) : (
    <ServiceCreditAdjustAdmin {...props} />
  );
}
