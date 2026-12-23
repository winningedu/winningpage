// POST /api/enrollment/request-change 요청과 응답 계약. 학생이 자기 학적(학년, 학급, 번호) 변경을 신청한다(사 #110).
// 서버 입력은 느슨하게 받고(requestChangeBody) 핸들러가 값마다 옛 code(BAD_REQUEST, CLASS_INVALID)로 거른다. 모든 칸이 선택이지만 하나는 있어야 한다.

import { z } from "zod";

export const requestChangeBody = z.looseObject({
  grade: z.unknown().optional(),
  groupName: z.unknown().optional(),
  className: z.unknown().optional(),
  number: z.unknown().optional(),
});

export const requestChangeResponse = z.looseObject({
  changeId: z.string(),
});
