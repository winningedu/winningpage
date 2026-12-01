// GET /api/site/company-news : 회사소개 페이지 회사소식 전체(company_news).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const companyNewsItem = z.looseObject({
  attachments: z.unknown(),
  category: z.string().nullable(),
  content: z.string().nullable(),
  created_at: z.string(),
  file_name: z.string().nullable(),
  file_url: z.string().nullable(),
  id: z.string(),
  image_url: z.string().nullable(),
  image_urls: z.unknown(),
  is_active: z.boolean(),
  is_pinned: z.boolean(),
  sort_order: z.number(),
  title: z.string(),
  updated_at: z.string(),
  view_count: z.number(),
});

export const companyNewsResponse = z.object({
  items: z.array(companyNewsItem),
});
