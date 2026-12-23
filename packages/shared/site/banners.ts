// GET /api/site/banners : Home 히어로 배너(banners).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const bannersItem = z.looseObject({
  id: z.number(),
  title: z.string(),
  highlight: z.string().nullable(),
  image_url: z.string().nullable(),
  button_text: z.string().nullable(),
  button_link: z.string().nullable(),
  sort_order: z.number().nullable(),
  is_active: z.boolean().nullable(),
  display_seconds: z.number(),
  start_date: z.string().nullable(),
  end_date: z.string().nullable(),
  tenant_id: z.string().nullable(),
});

export const bannersResponse = z.object({
  items: z.array(bannersItem),
});
