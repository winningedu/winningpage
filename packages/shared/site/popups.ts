// GET /api/site/popups : Home 팝업(popups).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const popupsQuery = z.object({
  /** 브라우저 시간대의 오늘(YYYY-MM-DD). 노출 기간 판정에 쓴다. */
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** 프리미엄 화면만 보낸다. 없으면 본 사이트(스쿨멘토 포함)다. */
  site: z.literal("premium").optional(),
});

export const popupsItem = z.looseObject({
  id: z.string(),
  title: z.string(),
  url: z.string().nullable(),
  image_url: z.string().nullable(),
  mobile_image_url: z.string().nullable(),
  open_new_window: z.boolean().nullable(),
  start_date: z.string().nullable(),
  end_date: z.string().nullable(),
  sort_order: z.number().nullable(),
  is_active: z.boolean().nullable(),
});

export const popupsResponse = z.object({
  items: z.array(popupsItem),
});
