import { HQ_TARGET_ID } from "@winning/shared/site/program-categories.js";
import { tenantOptionsSchema } from "@winning/shared/tenant-options/contract.js";
import { ApiError, api } from "@/lib/http/client";
import { matchesKeyword } from "@/pages/admin/shared/matchesKeyword";
import type { OptionSearch } from "@/pages/admin/types";

// tenants 에 없는 고정 선택지. 이 이름표 하나만 브라우저에서 거른다(기관은 서버가 거른다).
const HQ_OPTION = { value: HQ_TARGET_ID, label: "본사" };

// 노출 대상 multiSelect 의 서버 검색. q 는 이름 검색, ids 는 저장된 값의 이름 조회다.
export async function searchTenantOptions(
  search: OptionSearch,
  signal?: AbortSignal,
) {
  if ("ids" in search) {
    const ids = search.ids.filter((id) => id !== HQ_TARGET_ID);
    const fixed = search.ids.includes(HQ_TARGET_ID) ? [HQ_OPTION] : [];
    if (ids.length === 0) return fixed;
    return [
      ...fixed,
      ...(await readTenantOptions({
        searchParams: { ids: ids.join(",") },
        signal,
      })),
    ];
  }
  const fixed = matchesKeyword(HQ_OPTION.label, search.q) ? [HQ_OPTION] : [];
  const searchParams: Record<string, string> = search.q ? { q: search.q } : {};
  return [...fixed, ...(await readTenantOptions({ searchParams, signal }))];
}

// 엔진이 effect 안에서 명령형으로 부르는 로더라 react-query 없이 api 를 직접 쓴다.
// tenants 권한이 없는 관리자는 예전 RLS 처럼 빈 목록이다.
export async function readTenantOptions(
  ...request: [options?: Parameters<typeof api.get>[1]]
) {
  try {
    const { items } = await api
      .get("admin/tenant-options", ...request)
      .json(tenantOptionsSchema);
    return items.map((tenant) => ({ value: tenant.id, label: tenant.name }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return [];
    throw error;
  }
}
