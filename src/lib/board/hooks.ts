// 게시판, 칼럼 공개 읽기(/api/board/*)의 react-query 훅. 응답은 shared/board 의 zod 스키마로 읽는다.
// 옛 화면은 마운트할 때 한 번만 읽고 실패해도 다시 시도하지 않았다. 같은 동작을 지키려고 포커스 재조회와 재시도를 끈다.

import { useMutation, useQuery } from "@tanstack/react-query";
import { columnsResponse } from "../../../shared/board/columns.js";
import {
  type BoardTable,
  boardRowsResponse,
  boardViewResponse,
} from "../../../shared/board/rows.js";
import { api } from "../http/client";
import { browserTimeZone, isValidTimeZone } from "../time/zone";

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

/**
 * 조회수 +1(1일 1회 IP 기반 중복 방지는 서버 책임).
 * 조회수는 부가 기능이므로 **절대 throw 하지 않는다.** 서버 미배포, 권한 부족, 네트워크 실패 어느 경우에도
 * 상세 화면 렌더를 막으면 안 된다. 조용히 삼키되 console.warn 은 남긴다.
 */
export function useIncrementBoardView() {
  return useMutation({
    mutationFn: async ({
      table,
      id,
    }: {
      table: BoardTable;
      id: string | number | null | undefined;
    }) => {
      if (!id) {
        console.warn("조회수 증가 건너뜀: 잘못된 인자", { table, id });
        return;
      }
      // 하루 1회 집계의 하루는 보는 사람의 시간대 기준이다. 시간대를 못 얻으면 DB 가 거절하므로 호출하지 않는다.
      const timeZone = browserTimeZone();
      if (!isValidTimeZone(timeZone)) {
        console.warn("조회수 증가 건너뜀: 잘못된 시간대", { timeZone });
        return;
      }
      // 서버가 보는 사람의 IP 와 UA 로 하루 1회 중복을 막고, 시간대는 X-Time-Zone 헤더가 싣는다.
      await api
        .post("board/view", { json: { source: table, id: String(id) } })
        .json(boardViewResponse);
    },
    onError: (err) => console.warn("조회수 증가 실패(무시):", err),
  });
}
