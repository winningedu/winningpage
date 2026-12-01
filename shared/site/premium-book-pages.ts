// GET /api/site/premium-book-pages : 프리미엄 책자 뷰어(premium_book_pages).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const premiumBookPagesItem = z.looseObject({
  id: z.number(),
  sort_order: z.number(),
  image_url: z.string(),
});

export const premiumBookPagesResponse = z.object({
  items: z.array(premiumBookPagesItem),
});
