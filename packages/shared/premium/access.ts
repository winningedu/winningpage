// 프리미엄 회원 판정 계약(GET /api/premium/access). 화면은 이 값으로 안내 화면을 고른다.

import { z } from "zod";

export type PremiumAccess = z.output<typeof premiumAccessSchema>;

export const premiumAccessSchema = z.object({
  status: z.enum(["member", "console", "not_member", "not_started", "ended"]),
  /** 시작 전 안내에만 싣는 시작일(달력 날짜). */
  startDate: z.string().nullable(),
  /** 상담을 요청할 수 있는 학생(이용 중이거나 종료 뒤). 학부모는 false(COM-009). */
  canRequestConsult: z.boolean(),
});

export const premiumConsultRequestSchema = z.object({ requestId: z.number() });

/** 프리미엄 전용 서버 경로가 막거나 거절할 때의 code. */
export const PREMIUM_ACCESS_CODE = {
  NOT_MEMBER: "PREMIUM_NOT_MEMBER",
  NOT_STARTED: "PREMIUM_NOT_STARTED",
  ENDED: "PREMIUM_ENDED",
  CONSULT_REJECTED: "PREMIUM_CONSULT_REJECTED",
  CONSULT_ALREADY_SENT: "PREMIUM_CONSULT_ALREADY_SENT",
} as const;
