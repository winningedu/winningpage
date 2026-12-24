// 계약 학부모가 고를 자녀 목록 계약(GET /api/premium/children).

import { z } from "zod";

export const premiumChildrenSchema = z.object({
  children: z.array(z.object({ id: z.string(), name: z.string() })),
});
