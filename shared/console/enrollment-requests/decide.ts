// POST /api/console/enrollment-requests/decide 요청과 응답 계약. 학생의 학적 변경 신청을 승인하거나 거절한다(W13, W13c).

import { z } from "zod";
import { slotSchema } from "../enrollment-requests.js";

export const decideRequestSchema = z.object({
  changeId: z.string().min(1),
  approve: z.boolean(),
  rejectReason: z.string().nullish(),
});

export const decideResponseSchema = z.object({
  /** fn_decide_enrollment_change 가 돌려준 처리 결과(승인이면 applied, 거절이면 rejected). */
  status: z.string(),
  /** 토스트용 학생 이름(담임만 실명). */
  studentName: z.string(),
  /** 요청한 자리. */
  to: slotSchema,
});

/** 409 NUMBER_TAKEN 의 확장 멤버: 그 번호를 쓰는 학생. 가린 이름 여부는 서버가 정한다. */
export const numberTakenSchema = z.object({
  occupant: z.object({
    grade: z.string().nullable(),
    className: z.string(),
    number: z.number(),
    displayName: z.string().nullable(),
  }),
});
