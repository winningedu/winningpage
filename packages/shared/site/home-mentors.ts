// GET /api/site/home-mentors : 홈과 콜멘토 멘토 카드(home_mentor_strategies).
// 로그인 없이 읽는다. consent=1 이면 동의 확인 칸(consent_confirmed)도 준다(스쿨멘토 홈만 읽는다, 결정 25).

import { z } from "zod";

export const homeMentorsQuery = z.object({
  consent: z.literal("1").optional(),
});

export const homeMentorsItem = z.looseObject({
  id: z.string(),
  mentor_name: z.string(),
  badge: z.string().nullable(),
  title_lines: z.unknown(),
  photo_url: z.string().nullable(),
  photo_layout: z.unknown(),
  card_width: z.number().nullable(),
  sort_order: z.number(),
  consent_confirmed: z.boolean().optional(),
});

export const homeMentorsResponse = z.object({
  items: z.array(homeMentorsItem),
});
