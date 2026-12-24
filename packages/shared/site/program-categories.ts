// GET /api/site/program-categories : Home 서비스 카드(program_categories).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

/** 노출 대상 "본사"(일반 고객). tenants 에는 없는 값이다. */
export const HQ_TARGET_ID = "00000000-0000-0000-0000-000000000000";

export const programCategoriesItem = z.looseObject({
  created_at: z.string().nullable(),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  icon_image_url: z.string().nullable(),
  id: z.string(),
  is_active: z.boolean().nullable(),
  is_premium: z.boolean(),
  link: z.string().nullable(),
  name: z.string(),
  sort_order: z.number().nullable(),
  tenant_id: z.string().nullable().exactOptional(),
  tenant_ids: z.array(z.string()).nullable().exactOptional(),
  updated_at: z.string().nullable(),
});

export const programCategoriesResponse = z.object({
  items: z.array(programCategoriesItem),
});
