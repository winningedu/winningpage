// GET /api/site/notices : 공지사항 페이지 전체(notices).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const noticesItem = z.looseObject({
  attachments: z.unknown(),
  category: z.string().nullable(),
  content: z.string().nullable(),
  created_at: z.string().nullable(),
  file_name: z.string().nullable(),
  file_url: z.string().nullable(),
  id: z.string(),
  image_url: z.string().nullable(),
  image_urls: z.unknown(),
  is_active: z.boolean().nullable(),
  is_pinned: z.boolean().nullable(),
  sort_order: z.number().nullable(),
  title: z.string(),
  updated_at: z.string().nullable(),
  view_count: z.number(),
});

export const noticesResponse = z.object({
  items: z.array(noticesItem),
});
