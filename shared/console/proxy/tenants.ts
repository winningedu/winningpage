// GET /api/console/proxy/tenants 계약. 대행을 시작할 수 있는 본사 관리자가 받는 기관 목록(소속 미지정 기관 제외).

import { z } from "zod";

export type ProxyTenant = z.output<typeof proxyTenantSchema>;

export const proxyTenantSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
});

export const proxyTenantsResponseSchema = z.object({
  tenants: z.array(proxyTenantSchema),
});
