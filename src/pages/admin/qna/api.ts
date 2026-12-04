// 온라인문의 관리 화면의 서버 호출. 응답은 shared/qna 계약 스키마로 검증하고 조회는 react-query 키로 묶는다.

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/http/client";
import {
  type AdminExportQuery,
  type AdminListQuery,
  adminExportSchema,
  adminListSchema,
} from "../../../../shared/qna/admin.js";

const BASE = "admin/qna";

export const keys = {
  all: ["admin", "qna"] as const,
  list: (query: AdminListQuery) => [...keys.all, "list", query] as const,
};

/** 필터 값이 있는 것만 kind, status, page 순서로 붙인다. */
function searchOf(query: Partial<AdminListQuery>): string {
  const params = new URLSearchParams();
  if (query.kind) params.set("kind", query.kind);
  if (query.status) params.set("status", query.status);
  if (query.page) params.set("page", String(query.page));
  return params.toString();
}

export function useQnaList(query: AdminListQuery) {
  return useQuery({
    queryKey: keys.list(query),
    queryFn: ({ signal }) =>
      api
        .get(`${BASE}/posts?${searchOf(query)}`, { signal })
        .json(adminListSchema),
  });
}

/** 엑셀용 전체 목록. 게이트를 지난 뒤에만 부른다. */
export function fetchQnaExport(query: AdminExportQuery) {
  const search = searchOf(query);
  return api
    .get(search ? `${BASE}/export?${search}` : `${BASE}/export`)
    .json(adminExportSchema);
}
