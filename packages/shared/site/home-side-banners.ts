// GET /api/site/home-side-banners : Home 우측 배너(home_side_banners).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const homeSideBannersQuery = z.object({
  /** 브라우저 시간대의 오늘(YYYY-MM-DD). 노출 기간 판정에 쓴다. */
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const homeSideBannersItem = z.looseObject({
  created_at: z.string(),
  display_seconds: z.number(),
  end_date: z.string().nullable(),
  id: z.string(),
  image_url: z.string().nullable(),
  is_active: z.boolean(),
  link_url: z.string().nullable(),
  mobile_image_url: z.string().nullable(),
  open_new_window: z.boolean(),
  sort_order: z.number(),
  start_date: z.string().nullable(),
  subtitle: z.string().nullable(),
  tenant_id: z.string().nullable(),
  title: z.string(),
  updated_at: z.string(),
});

export const homeSideBannersResponse = z.object({
  items: z.array(homeSideBannersItem),
});
