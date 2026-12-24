// 프리미엄 회원 판정 계약(GET /api/premium/access). 화면은 이 값으로 안내 화면을 고른다.

import { z } from "zod";

export type PremiumAccess = z.output<typeof premiumAccessSchema>;

export const premiumAccessSchema = z.object({
  status: z.enum(["member", "console", "not_member", "not_started", "ended"]),
  /** 시작 전 안내에만 싣는 시작일(달력 날짜). */
  startDate: z.string().nullable(),
  /** 종료 뒤의 학생만 true(COM-009). */
  canRequestConsult: z.boolean(),
});
