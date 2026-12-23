// GET /api/site/home-section-copy : Home 섹션 제목(home_section_copy).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const homeSectionCopyItem = z.looseObject({
  section_key: z.string(),
  eyebrow: z.string().nullable(),
  title_main: z.string(),
  title_sub: z.string().nullable(),
});

export const homeSectionCopyResponse = z.object({
  items: z.array(homeSectionCopyItem),
});
