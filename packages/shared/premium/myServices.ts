// 프리미엄 MY서비스 계약(GET /api/premium/my-services).

import { z } from "zod";
import { serviceKeySchema } from "#shared/console/students.js";

export type PremiumReport = z.output<typeof premiumReportSchema>;

export const premiumReportSchema = z.object({
  service: serviceKeySchema,
  /** 결과 화면 주소에 넣는 값. 목표관리는 화면이 id 없이 연다. */
  id: z.string().nullable(),
  completedAt: z.string(),
});
