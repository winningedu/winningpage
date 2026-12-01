// GET /api/site/page-content?slug=... : 세부 페이지 한 건(page_contents 의 활성 행).
// 로그인 없이 읽는다. 행이 없으면 404 이다.

import { z } from "zod";

export const pageContentQuery = z.object({
  slug: z.string().min(1),
});

export const pageContentResponse = z.looseObject({
  body: z.string().nullable(),
  button_link: z.string().nullable(),
  button_text: z.string().nullable(),
  created_at: z.string().nullable(),
  id: z.string(),
  image_url: z.string().nullable(),
  image_urls: z.unknown(),
  is_active: z.boolean().nullable(),
  menu_group: z.string(),
  menu_group_order: z.number().nullable(),
  menu_label: z.string(),
  slug: z.string(),
  sort_order: z.number().nullable(),
  subtitle: z.string().nullable(),
  title: z.string(),
  updated_at: z.string().nullable(),
});
