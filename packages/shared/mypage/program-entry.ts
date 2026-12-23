// 이용개시 시작 로그 계약. POST /api/mypage/program-entry 의 요청, 응답 스키마.
// program_key 는 program_access_grants 의 키(target, diagnose 등)다. 부여가 없어도 오류가 아니다(DB 함수가 0행으로 끝낸다).

import { z } from "zod";

export type ProgramEntryBody = z.input<typeof programEntryBody>;

export const programEntryBody = z.object({ program_key: z.string().min(1) });

export const programEntryResponse = z.looseObject({
  program_key: z.string(),
});
