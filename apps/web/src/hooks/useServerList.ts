// 서버가 거르고 나누는 목록의 화면 쪽 상태. 검색어(q)와 쪽 번호(page)는 주소에 둔다.

import { cutKeyword } from "@winning/shared/common/keyword.js";
import { parsePage } from "@winning/shared/common/pagination.js";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";

const SEARCH_DEBOUNCE_MS = 300;

export function useListParams() {
  const [searchParams, setSearchParams] = useSearchParams();
  const typed = cutKeyword((searchParams.get("q") ?? "").trim());
  const urlPage = parsePage(searchParams.get("page"));
  // 조회에 쓰는 q 와 page 는 함께 바뀐다. 주소의 q 가 다르면 둘 다 300 ms 뒤에 옮긴다.
  const [applied, setApplied] = useState({ q: typed, page: urlPage });
  if (typed === applied.q && urlPage !== applied.page)
    setApplied({ q: typed, page: urlPage });
  useEffect(() => {
    if (typed === applied.q) return;
    const timer = setTimeout(
      () => setApplied({ q: typed, page: urlPage }),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [typed, urlPage, applied.q]);
  const setPage = useCallback(
    (next: number, replace = false) =>
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (next > 1) params.set("page", String(next));
          else params.delete("page");
          return params;
        },
        { replace },
      ),
    [setSearchParams],
  );
  return { ...applied, setPage };
}

/** 받은 행의 쪽(rowsPage)을 돌려주고, 행이 없는 뒤쪽이면 1쪽으로 옮긴다. */
export function useListPage(
  list: { data?: { items: unknown[] } | undefined; isPlaceholderData: boolean },
  { page, setPage }: ReturnType<typeof useListParams>,
) {
  const [rowsPage, setRowsPage] = useState(page);
  if (!list.isPlaceholderData && rowsPage !== page) setRowsPage(page);
  const pastEnd =
    page > 1 && !list.isPlaceholderData && list.data?.items.length === 0;
  useEffect(() => {
    if (pastEnd) setPage(1, true);
  }, [pastEnd, setPage]);
  return rowsPage;
}
