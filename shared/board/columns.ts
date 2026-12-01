// 교육칼럼 읽기 계약(galleries, column_categories). 읽기 정책은 활성 행만 anon 에 준다.

import { z } from "zod";

export interface ColumnRow {
  id: string | number;
  title?: string;
  category?: string;
  content?: string;
  content_json?: unknown;
  image_url?: string;
  image_urls?: unknown;
  view_count?: number;
  is_featured?: boolean;
  published_at?: string;
  created_at?: string;
  [key: string]: unknown;
}

/** GET /api/board/column-categories */
export const columnCategoriesResponse = z.object({
  items: z.array(z.string()),
});

/** GET /api/board/columns */
export const columnsResponse = z.object({
  items: z.array(z.custom<ColumnRow>()),
});

/** GET /api/board/column?id= */
export const columnQuery = z.object({ id: z.string().min(1) });

export const columnResponse = z.object({ item: z.custom<ColumnRow>() });
