// 엔진 섹션 목록 쿼리의 단일 정의. Admin.tsx 와 라우트 미들웨어(선받기)가 같은 키로 만나도록 여기서만 만든다.
// 가볍게 유지한다: 미들웨어가 초기 번들에서 import 하므로 Admin.tsx, configs, React 컴포넌트를 끌어오지 않는다.

import { queryOptions } from "@tanstack/react-query";
import { parsePage } from "@winning/shared/common/pagination.js";
import {
  DEFAULT_REVIEW_STALE_MONTHS,
  REVIEW_STALE_MONTHS,
} from "@winning/shared/sections/contract.js";
import { ADMIN_SERVER_PAGINATE_SECTION_KEYS } from "@/pages/admin/adminSectionKeys";
import {
  fetchSectionList,
  type SectionPageParams,
  sectionKeys,
} from "@/pages/admin/engine/api";
import type { ReviewStaleMonths } from "@/pages/admin/types";

interface ConditionState {
  filter: string;
  stale: boolean;
  months: ReviewStaleMonths;
}

/** 걸린 조건만 싣는다. 비어 있는 조건은 키와 요청에 없다. */
export function listConditions({ filter, stale, months }: ConditionState) {
  return {
    ...(filter && { filter }),
    ...(stale && {
      stale: "1" as const,
      months,
    }),
  };
}

/** 주소의 months. 선택지에 없으면 기본값이다. */
export function parseStaleMonths(value: string | null): ReviewStaleMonths {
  return (
    REVIEW_STALE_MONTHS.find((option) => option === Number(value)) ??
    DEFAULT_REVIEW_STALE_MONTHS
  );
}

/** 주소의 page(1 이상 정수, 아니면 1), q(없으면 빈 문자열), 필터, 미검토. */
export function parseListPageAndQ(params: URLSearchParams) {
  return {
    page: parsePage(params.get("page")),
    q: params.get("q") ?? "",
    ...listConditions({
      filter: params.get("filter") ?? "",
      stale: params.get("stale") === "1",
      months: parseStaleMonths(params.get("months")),
    }),
  };
}

/** 서버 페이지 섹션만 조건이 키에 들어가고, 그 외 섹션은 무시하고 전량을 받는다. */
export function sectionListQueryOptions(key: string, list: SectionPageParams) {
  const params = (
    ADMIN_SERVER_PAGINATE_SECTION_KEYS as readonly string[]
  ).includes(key)
    ? list
    : undefined;
  return queryOptions({
    queryKey: sectionKeys.list(key, params),
    queryFn: ({ signal }) => fetchSectionList(key, params, signal),
  });
}
