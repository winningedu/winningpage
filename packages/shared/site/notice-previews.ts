// GET /api/site/notice-previews : Home 공지사항 미리보기(notices).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const noticePreviewsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50),
});

export const noticePreviewsItem = z.looseObject({
  id: z.string(),
  title: z.string(),
  created_at: z.string().nullable(),
  is_pinned: z.boolean().nullable(),
  sort_order: z.number().nullable(),
  category: z.string().nullable(),
});

export const noticePreviewsResponse = z.object({
  items: z.array(noticePreviewsItem),
});
