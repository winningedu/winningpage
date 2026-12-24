// GET /api/enrollment/me 응답 계약. 학생 본인의 올해 학적과 열린 변경 신청이다. 학적이 없으면 enrollment 와 pending 은 null 이다.
// groupName, className, number 는 학년도 전환으로 비워진 학생이면 null 이다.

import { z } from "zod";

/** 학년, 그룹, 반, 번호. 학년도 전환으로 비워진 학생이면 className 과 number 는 null 이다. */
export const enrollmentClass = z.object({
  grade: z.string().nullable(),
  groupName: z.string().nullable(),
  className: z.string().nullable(),
  number: z.number().nullable(),
});

const classFields = enrollmentClass.shape;

export const meResponse = z.looseObject({
  orgType: z.string().nullable(),
  /** 기타(catch-all) 소속이면 true. 소속코드로 기관을 옮기기 전이다(결정 96). */
  isCatchAll: z.boolean(),
  /** 위닝에듀 프리미엄 기관이면 true. 반은 지정이 정하므로 입력과 변경 신청 화면을 숨긴다. */
  isPremium: z.boolean(),
  enrollment: z
    .looseObject({ schoolYear: z.number(), ...classFields })
    .nullable(),
  pending: z.looseObject({ createdAt: z.string(), ...classFields }).nullable(),
});
