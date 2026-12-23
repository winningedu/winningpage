// GET /api/console/enrollment-requests/count 응답 계약. 콘솔 셸(ConsoleLayout)의 승인 대기 배지 숫자다.

import { z } from "zod";

export const countResponseSchema = z.object({
  count: z.number(),
});
