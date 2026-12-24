// GET /api/site/footer-operator-images : 푸터 운영기관 이미지(footer_operator_images).
// 로그인 없이 읽는다(옛 브라우저 호출이 anon 으로 읽던 공개 자료). 행과 열 범위는 route 파일 머리 주석을 본다.

import { z } from "zod";

export const footerOperatorImagesItem = z.looseObject({
  image_url: z.string(),
  title: z.string(),
  tenant_id: z.string().nullable(),
});

export const footerOperatorImagesResponse = z.object({
  items: z.array(footerOperatorImagesItem),
});
