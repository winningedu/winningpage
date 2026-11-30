// POST /api/console/proxy/end 계약. 열린 대행 세션이 없으면 이미 끝난 것이라 ended 가 false 다.

import { z } from "zod";

export const proxyEndResponseSchema = z.discriminatedUnion("ended", [
  z.object({ ended: z.literal(false) }),
  z.object({ ended: z.literal(true), sessionId: z.string() }),
]);
