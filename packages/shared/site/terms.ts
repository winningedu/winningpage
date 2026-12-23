// GET /api/site/terms?codes=a,b : 약관 본문(terms 의 활성 행).
// 로그인 없이 읽는다.

import { z } from "zod";

export const termsQuery = z.object({
  /** 쉼표로 이은 약관 코드. */
  codes: z.string().min(1),
});

export const termsItem = z.looseObject({
  code: z.string(),
  title: z.string(),
  content: z.string().nullable(),
  effective_from: z.string(),
  route: z.string().nullable(),
});

export const termsResponse = z.object({
  items: z.array(termsItem),
});
