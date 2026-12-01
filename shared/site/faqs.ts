// GET /api/site/faqs : FAQ 페이지(faqs).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const faqsItem = z.looseObject({
  answer: z.string().nullable(),
  category: z.string(),
  content_json: z.unknown().nullable(),
  created_at: z.string().nullable(),
  id: z.string(),
  is_active: z.boolean().nullable(),
  question: z.string(),
  sort_order: z.number().nullable(),
  updated_at: z.string().nullable(),
});

export const faqsResponse = z.object({
  items: z.array(faqsItem),
});
