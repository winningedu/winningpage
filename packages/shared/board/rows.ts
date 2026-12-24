// 게시판(회사소식, 공지사항) 목록 계약과 조회수(교육칼럼 포함) 계약. 읽기 정책은 활성 행만 anon 에 준다.
// 행 타입은 아래 zod 스키마에서 나온다.

import { z } from "zod";

export type BoardTable = (typeof BOARD_TABLES)[number];
export type BoardRow = z.output<typeof boardRowSchema>;

const BOARD_TABLES = ["company_news", "notices"] as const;

const boardRowSchema = z.looseObject({
  id: z.union([z.string(), z.number()]).exactOptional(),
  title: z.string().nullable().exactOptional(),
  content: z.string().nullable().exactOptional(),
  is_pinned: z.boolean().nullable().exactOptional(),
  sort_order: z.number().nullable().exactOptional(),
  created_at: z.string().nullable().exactOptional(),
  view_count: z.number().nullable().exactOptional(),
});

/** GET /api/board/rows?source=company_news|notices */
export const boardRowsQuery = z.object({ source: z.enum(BOARD_TABLES) });

export const boardRowsResponse = z.object({
  items: z.array(boardRowSchema),
});

/** POST /api/board/view. 보는 사람의 시간대는 X-Time-Zone 헤더가 맡는다. */
export const boardViewBody = z.object({
  source: z.enum([...BOARD_TABLES, "galleries"]),
  id: z.uuid(),
});

export const boardViewResponse = z.object({ view_count: z.number() });
