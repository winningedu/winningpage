// PUT /api/student-profile
// Authorization: Bearer <access_token>
//
// 학생 공용 프로필(student_profiles) 본인 행 upsert. 브라우저가 RLS "insert own", "update own" 으로 하던 쓰기를 옮겼다.
// 보낸 칸만 쓰고(화면마다 칸이 다르다), profile_id 와 updated_by 는 토큰의 사용자다.
// fn_student_profiles_stamp 트리거는 auth.uid() 가 있을 때만 updated_by 를 채워 서비스 역할에서는 비므로 여기서 채운다.
// QA 이면서 관리자인 계정의 쓰기는 옛 트리거(fn_block_qa_admin_write, WC104)처럼 403 QA_ACCOUNT_READ_ONLY 로 막는다.
// 응답 204. 400 VALIDATION_FAILED(칸 범위, 모르는 칸), 401, 500.

import { studentProfileBody } from "../../../shared/student-profile/contract.js";
import { assertNotQaAdminWrite } from "../../_lib/adminAuth.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";

const guard = user({
  unhandledMessage: "학생 정보를 저장하지 못했습니다.",
  logLabel: "student-profile",
  headers: { "Cache-Control": "no-store" },
});

export const profile = userFactory
  .createApp()
  .put("/", guard, validate("json", studentProfileBody), async (c) => {
    const userId = c.var.user.id;
    await assertNotQaAdminWrite(c.var.supabaseAdmin, userId);
    const { error } = await c.var.supabaseAdmin
      .from("student_profiles")
      .upsert(
        { profile_id: userId, ...c.req.valid("json"), updated_by: userId },
        { onConflict: "profile_id" },
      );
    if (error) throw error;
    return c.body(null, 204);
  })
  .all("/", methodNotAllowed("PUT"));
