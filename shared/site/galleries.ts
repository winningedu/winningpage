// GET /api/site/galleries : Home 칼럼 박스(galleries).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const galleriesItem = z.looseObject({
  category: z.string().nullable(),
  content: z.string().nullable(),
  content_json: z.unknown().nullable(),
  created_at: z.string().nullable(),
  id: z.string(),
  image_url: z.string().nullable(),
  image_urls: z.unknown(),
  is_active: z.boolean().nullable(),
  is_featured: z.boolean(),
  link_url: z.string().nullable(),
  published_at: z.string().nullable(),
  sort_order: z.number().nullable(),
  title: z.string(),
  updated_at: z.string().nullable(),
  video_duration_seconds: z.number().nullable(),
  view_count: z.number(),
});

export const galleriesResponse = z.object({
  items: z.array(galleriesItem),
});
