// GET /api/site/page-contents : 헤더와 푸터 메뉴 목록(page_contents 의 메뉴 칸).
// 로그인 없이 읽는다.

import { z } from "zod";

export const pageContentsItem = z.looseObject({
  menu_group: z.string(),
  menu_group_order: z.number().nullable(),
  menu_label: z.string(),
  title: z.string(),
  slug: z.string(),
  sort_order: z.number().nullable(),
  is_active: z.boolean().nullable(),
});

export const pageContentsResponse = z.object({
  items: z.array(pageContentsItem),
});
