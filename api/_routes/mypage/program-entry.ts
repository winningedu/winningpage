// POST /api/mypage/program-entry
// Authorization: Bearer <access_token>
//
// 이용개시 시작 로그. 계약은 packages/shared/mypage/program-entry.ts 다. 약관 [별표 1]의 이용개시 시점(서비스 로그인 실행 시점)의 입증 기록을 만든다.
// fn_mark_program_entry 는 auth.uid() 로 본인을 정하는 함수라 service_role 이 아니라 호출자 토큰의 클라이언트로 불러 함수 자신의 범위가 그대로 적용된다
// (본인 program_key 의 살아있는 부여 중 first_accessed_at 이 비어 있는 행에 최초 1회만 now() 를 적는다. 부여가 없어도 오류가 아니다).
// 같은 키로 다시 불러도 이미 값이 있으면 아무것도 바뀌지 않는다(멱등, 함수 자신이 보장한다).
// 쓰는 표 program_access_grants 에는 트리거 trg_qa_admin_write_block 이 있어 QA 관리자 계정의 쓰기를 먼저 403 으로 막는다.
//
//   200 { program_key }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   403 QA_ACCOUNT_READ_ONLY   500

import {
  programEntryBody,
  type programEntryResponse,
} from "@winning/shared/mypage/program-entry.js";
import type { z } from "zod";
import { assertNotQaAdminWrite } from "#api/_lib/adminAuth.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "이용 시작을 기록하지 못했습니다.",
  logLabel: "mypage/program-entry",
  headers: { "Cache-Control": "no-store" },
});

export const programEntry = userFactory
  .createApp()
  .post("/", guard, validate("json", programEntryBody), async (c) => {
    const { program_key } = c.req.valid("json");
    await assertNotQaAdminWrite(c.var.supabaseAdmin, c.var.user.id);
    const { error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_mark_program_entry",
      { p_program_key: program_key },
    );
    if (error) throw error;
    return c.json({ program_key } satisfies z.output<
      typeof programEntryResponse
    >);
  })
  .all("/", methodNotAllowed("POST"));
