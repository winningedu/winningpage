// 게시판, 칼럼 공개 읽기(/api/board/*)의 react-query 훅. 응답은 shared/board 의 zod 스키마로 읽는다.
// 옛 화면은 마운트할 때 한 번만 읽고 실패해도 다시 시도하지 않았다. 같은 동작을 지키려고 포커스 재조회와 재시도를 끈다.

import { useQuery } from "@tanstack/react-query";
import { columnsResponse } from "../../../shared/board/columns.js";
import {
  type BoardTable,
  boardRowsResponse,
} from "../../../shared/board/rows.js";
import { api } from "../http/client";

interface Gate {
  enabled?: boolean;
}

const ONCE = { refetchOnWindowFocus: false, retry: false } as const;

/** 회사소식, 공지사항 활성 글 전량. */
export function useBoardRows(table: BoardTable, { enabled = true }: Gate = {}) {
  return useQuery({
    queryKey: ["board", "rows", table],
    queryFn: ({ signal }) =>
      api
        .get("board/rows", { searchParams: { source: table }, signal })
        .json(boardRowsResponse),
    enabled,
    ...ONCE,
  });
}

/** 활성 칼럼 전량 최신순. */
export function useColumns() {
  return useQuery({
    queryKey: ["board", "columns"],
    queryFn: ({ signal }) =>
      api.get("board/columns", { signal }).json(columnsResponse),
    ...ONCE,
  });
}
