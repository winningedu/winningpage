import { tenantOptionsSchema } from "@winning/shared/tenant-options/contract.js";
import { ApiError, api } from "@/lib/http/client";
import type { OptionSearch } from "@/pages/admin/types";

// 노출 대상 multiSelect 의 서버 검색. q 는 이름 검색, ids 는 저장된 값의 이름 조회다.
// tenants 권한이 없는 관리자는 loadTenantOptions 처럼 빈 목록이다.
export async function searchTenantOptions(
  search: OptionSearch,
  signal?: AbortSignal,
) {
  const searchParams: Record<string, string> = {};
  if ("ids" in search) searchParams.ids = search.ids.join(",");
  else if (search.q) searchParams.q = search.q;
  try {
    const { items } = await api
      .get("admin/tenant-options", { searchParams, signal })
      .json(tenantOptionsSchema);
    return items.map((tenant) => ({ value: tenant.id, label: tenant.name }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return [];
    throw error;
  }
}
