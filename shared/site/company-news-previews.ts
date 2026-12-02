// GET /api/site/company-news-previews : Home 회사소식 미리보기(company_news).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const companyNewsPreviewsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50),
});

export const companyNewsPreviewsItem = z.looseObject({
  id: z.string(),
  title: z.string(),
  created_at: z.string(),
  is_pinned: z.boolean(),
  sort_order: z.number(),
  category: z.string().nullable(),
});

export const companyNewsPreviewsResponse = z.object({
  items: z.array(companyNewsPreviewsItem),
});
