// 프리미엄의 서비스 상태(작성 전, 진행, 완료)와 콘솔 학생 목록의 프리미엄 칸.

import { z } from "zod";

export type ServiceProgress = z.output<typeof serviceProgressSchema>;

export const serviceProgressSchema = z.enum([
  "not_started",
  "in_progress",
  "done",
]);

export const premiumStudentSchema = z.object({
  /** 회원 로그인 아이디. */
  loginId: z.string().nullable(),
  /** 6대 서비스 가운데 완료 수. */
  doneCount: z.number(),
  /** 이용 종료일까지 남은 날. 종료일은 0, 지났으면 음수, 지정 기록이 없으면 null. */
  dday: z.number().nullable(),
});
