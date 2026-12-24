// 멘토 지원 FAQ 계약. GET /api/mentor-apply/faq 의 응답 스키마. 로그인 없이 읽는다.

import { z } from "zod";

export const mentorApplyFaqResponseSchema = z.looseObject({
  items: z.array(
    z.looseObject({
      question: z.string(),
      answer: z.string(),
      is_notice: z.boolean(),
    }),
  ),
  copy: z.array(
    z.looseObject({
      copy_key: z.string(),
      copy_value: z.string(),
    }),
  ),
});
