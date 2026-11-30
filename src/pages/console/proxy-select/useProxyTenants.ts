// GET /api/console/proxy/tenants. 대행할 수 있는 본사 관리자만 목록을 받는다.
// 서버가 응답을 거절하면(대행 권한이 없는 계정) null 이다(입구 가드와 W5a 가 같은 결과를 쓴다). 응답 자체가 없으면 오류다.

import { useQuery } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/http/client";
import {
  type ProxyTenant,
  proxyTenantsResponseSchema,
} from "../../../../shared/console/proxy/tenants.js";

const PROXY_TENANTS_KEY = ["console", "proxy-tenants"] as const;

export function useProxyTenants(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: PROXY_TENANTS_KEY,
    queryFn: async ({ signal }): Promise<ProxyTenant[] | null> => {
      try {
        const body = await api
          .get("console/proxy/tenants", { signal })
          .json(proxyTenantsResponseSchema);
        return body.tenants;
      } catch (error) {
        if (error instanceof ApiError && error.status !== null) return null;
        throw error;
      }
    },
    retry: false,
    refetchOnWindowFocus: false,
    ...options,
  });
}
