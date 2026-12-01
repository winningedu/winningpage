// 게시판(회사소식, 공지사항) 목록과 조회수 계약. 두 테이블 모두 읽기 정책이 활성 행만 anon 에 준다.
// 행은 테이블 열 그대로라 서버가 걸러 내보내고 브라우저는 다시 파싱하지 않는다(DB 행은 z.custom 타입만 건다).

import { z } from "zod";

export const BOARD_TABLES = ["company_news", "notices"] as const;

export type BoardTable = (typeof BOARD_TABLES)[number];

export interface BoardRow {
  id?: string | number;
  title?: string | null;
  content?: string | null;
  is_pinned?: boolean | null;
  sort_order?: number | null;
  created_at?: string | null;
  view_count?: number | null;
  [key: string]: unknown;
}

/** GET /api/board/rows?source=company_news|notices */
export const boardRowsQuery = z.object({ source: z.enum(BOARD_TABLES) });

export const boardRowsResponse = z.object({
  items: z.array(z.custom<BoardRow>()),
});

/** POST /api/board/view. 보는 사람의 시간대는 X-Time-Zone 헤더가 맡는다. */
export const boardViewBody = z.object({
  source: z.enum(BOARD_TABLES),
  id: z.uuid(),
});

export const boardViewResponse = z.object({ view_count: z.number() });
