// GET /api/site/university-acceptances : Home 합격생 대학(university_acceptances).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const universityAcceptancesItem = z.looseObject({
  count: z.number().nullable(),
  created_at: z.string().nullable(),
  emblem_url: z.string().nullable(),
  id: z.string(),
  is_active: z.boolean().nullable(),
  name: z.string(),
  sort_order: z.number().nullable(),
  subtitle: z.string().nullable(),
  track: z.string(),
});

export const universityAcceptancesResponse = z.object({
  items: z.array(universityAcceptancesItem),
});
