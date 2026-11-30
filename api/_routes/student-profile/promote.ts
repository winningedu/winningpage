// POST /api/student-profile/promote
// Authorization: Bearer <access_token>
//
// 새 학년도 승급(성장설계 시작 화면 모달). 본인 student_profiles 행의 학년과 학기만 바꾼다(RLS "update own" 과 같은 범위).
// QA 이면서 관리자인 계정의 쓰기는 옛 트리거(fn_block_qa_admin_write, WC104)처럼 403 QA_ACCOUNT_READ_ONLY 로 막는다.
// 응답 204. 본인 행이 없으면 404 STUDENT_PROFILE_NOT_FOUND(옛 브라우저 경로의 0행 갱신 no_row), 400, 401, 500.

import {
  STUDENT_PROFILE_CODE,
  studentPromoteBody,
} from "../../../shared/student-profile/contract.js";
import { assertNotQaAdminWrite } from "../../_lib/adminAuth.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";

const guard = user({
  unhandledMessage: "학년을 바꾸지 못했습니다.",
  logLabel: "student-profile/promote",
  headers: { "Cache-Control": "no-store" },
});

export const promote = userFactory
  .createApp()
  .post("/", guard, validate("json", studentPromoteBody), async (c) => {
    const userId = c.var.user.id;
    const next = c.req.valid("json");
    await assertNotQaAdminWrite(c.var.supabaseAdmin, userId);
    const { data, error } = await c.var.supabaseAdmin
      .from("student_profiles")
      .update({
        grade: `고${next.grade}`,
        semester: next.semester,
        updated_by: userId,
      })
      .eq("profile_id", userId)
      .select("profile_id");
    if (error) throw error;
    if (!data || data.length === 0) {
      throw new ProblemError(
        404,
        "학생 정보가 없습니다.",
        STUDENT_PROFILE_CODE.NOT_FOUND,
      );
    }
    return c.body(null, 204);
  })
  .all("/", methodNotAllowed("POST"));
