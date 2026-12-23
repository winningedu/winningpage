// POST /api/console/enrollment/export 요청과 응답 계약. W7 엑셀 출력 기록(교 #227)이다. 파일은 브라우저가 만든다.

import { z } from "zod";

export const exportRequestSchema = z.object({
  /** 출력한 반 수. */
  classCount: z.number().int().min(0),
});

export const exportResponseSchema = z.object({});
