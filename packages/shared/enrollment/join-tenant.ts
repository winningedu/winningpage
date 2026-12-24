// POST /api/enrollment/join-tenant 요청과 응답 계약. 기타 소속 학생이 소속코드로 기관을 스스로 옮긴다(결정 96).
// 서버 입력은 느슨하게 받고(joinTenantBody) 핸들러가 값마다 옛 code(BAD_REQUEST, CLASS_REQUIRED, CLASS_INVALID)로 거른다.

import { z } from "zod";

export const joinTenantBody = z.looseObject({
  code: z.unknown().optional(),
  grade: z.unknown().optional(),
  groupName: z.unknown().optional(),
  className: z.unknown().optional(),
  number: z.unknown().optional(),
});

/** 브라우저가 보내는 값. 번호는 선택이다(결정 98.10). */
export const joinTenantFields = z.object({
  code: z.string(),
  grade: z.string(),
  groupName: z.string().optional(),
  className: z.string(),
  number: z.number().optional(),
});

export const joinTenantResponse = z.looseObject({
  tenantId: z.string(),
  tenantName: z.string(),
  enrollmentId: z.string(),
});
