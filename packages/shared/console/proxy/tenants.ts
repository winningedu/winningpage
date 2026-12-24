// GET /api/console/proxy/tenants(보기 목록)와 /search(50곳씩 나누고 검색) 계약.
// 대행을 시작할 수 있는 본사 관리자가 받는 기관이며 소속 미지정 기관은 뺀다.

import { z } from "zod";
import { keywordParam } from "#shared/common/keyword.js";
import { pageParam } from "#shared/common/pagination.js";

export type ProxyTenant = z.output<typeof proxyTenantSchema>;

export type ProxyTenantsPage = z.output<typeof proxyTenantsPageSchema>;

export const PROXY_TENANTS_PAGE_SIZE = 50;

const proxyTenantSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
});

export const proxyTenantsResponseSchema = z.object({
  tenants: z.array(proxyTenantSchema),
});

/** GET /search 검색 파라미터. */
export const proxyTenantsSearchQuery = z.object({
  page: pageParam,
  q: keywordParam,
});

export const proxyTenantsPageSchema = z.object({
  items: z.array(proxyTenantSchema),
  total: z.number(),
});
