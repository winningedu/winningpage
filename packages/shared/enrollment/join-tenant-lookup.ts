// POST /api/enrollment/join-tenant-lookup 요청과 응답 계약. 기타 소속 학생이 옮길 기관을 소속코드로 확인한다(결정 96).
// code 는 어떤 값이든 받고 핸들러가 비어 있으면 옛 code BAD_REQUEST 로 거른다.

import { z } from "zod";

export const joinTenantLookupBody = z.looseObject({
  code: z.unknown().optional(),
});

export const joinTenantLookupResponse = z.looseObject({
  name: z.string(),
  orgType: z.string().nullable(),
});
