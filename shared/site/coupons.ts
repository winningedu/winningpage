// GET /api/site/coupons : 가격 안내 쿠폰 문구(coupons).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const couponsItem = z.looseObject({
  id: z.string(),
  title: z.string(),
  valid_until: z.string().nullable(),
});

export const couponsResponse = z.object({
  items: z.array(couponsItem),
});
