// POST /api/enrollment/self-assign 요청과 응답 계약. 학급이 비어 있는 학생이 스스로 학급과 번호를 정한다(사 #109).
// 서버 입력은 느슨하게 받고(selfAssignBody) 핸들러가 값마다 옛 code(BAD_REQUEST, CLASS_INVALID)로 거른다. 학생 id 와 기관은 받지 않는다.

import { z } from "zod";

export const selfAssignBody = z.looseObject({
  grade: z.unknown().optional(),
  groupName: z.unknown().optional(),
  className: z.unknown().optional(),
  number: z.unknown().optional(),
});

/** 브라우저가 보내는 값. 학적 폼이 self-assign 과 request-change 에 같이 쓴다. */
export const enrollmentFields = z.object({
  grade: z.string(),
  groupName: z.string().optional(),
  className: z.string(),
  number: z.number(),
});

export const selfAssignResponse = z.looseObject({
  enrollmentId: z.string(),
  classId: z.string().nullable(),
  version: z.number(),
});
