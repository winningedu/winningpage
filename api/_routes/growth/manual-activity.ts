// POST /api/growth/manual-activity    활동 직접 입력 한 행을 넣는다(명세 No.41).
// DELETE /api/growth/manual-activity  본인이 넣은 직접 입력 행 하나를 지운다.
// Authorization: Bearer <access_token>
//
// 브라우저가 activity_records 에 RLS 로 직접 쓰던 일을 옮긴 것이다(그 쓰기 정책은 20261203053747_security_server_only.sql 에서 지웠다). 옛 RLS 는
// profile_id = auth.uid() 이고 source_program = 'manual' 인 행만 넣고 지우게 했다. 서비스 롤에는 RLS 가 없으므로
// 같은 범위를 쿼리 조건으로 직접 건다. 쓰는 열도 브라우저가 쓰던 열만이다. update 는 브라우저가 쓰지 않아 열지 않는다.
// source_program manual 은 status 가 planned 또는 draft 여야 해서(activity_records_manual_shape_check) draft 로 넣는다.
// 집계와 판정은 서버 summary 가 다시 계산한다.
//
//   POST   200 { id }    400 VALIDATION_FAILED   409 MANUAL_ACTIVITY_LIMIT(본인 직접 입력 행이 MANUAL_ACTIVITY_MAX 개를 넘는다)
//   DELETE 200 {}        400 VALIDATION_FAILED   id 가 없거나 남의 행이어도 200 이다(RLS 로 막히던 삭제도 오류 없이 0건이었다)
//
// QA 이면서 관리자인 계정의 쓰기는 옛 트리거(fn_block_qa_admin_write, WC104)처럼 403 QA_ACCOUNT_READ_ONLY 로 막는다(assertNotQaAdminWrite).
// 이용권은 보지 않는다. 브라우저 쓰기 때도 RLS 에 이용권 조건이 없었다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import { normalizeActivityGroup } from "../../../shared/activity/group.js";
import {
  MANUAL_ACTIVITY_ERROR,
  MANUAL_ACTIVITY_MAX,
  manualActivityBody,
  manualActivityDeleteBody,
  type manualActivityDeleteResponse,
  type manualActivityResponse,
} from "../../../shared/growth/manual-activity.js";
import { assertNotQaAdminWrite } from "../../_lib/adminAuth.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";

const LIMIT_MESSAGE = `직접 입력한 활동은 ${MANUAL_ACTIVITY_MAX}개까지 저장할 수 있어요.`;

/** 본인이 넣은 직접 입력 행 수. */
async function countManual(
  db: SupabaseClient,
  profileId: string,
): Promise<number> {
  const { count, error } = await db
    .from("activity_records")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", profileId)
    .eq("source_program", "manual");
  if (error)
    throw new Error(`activity_records 개수 조회 실패: ${error.message}`);
  return count ?? 0;
}

const guard = user({
  unhandledMessage: "활동을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
  logLabel: "growth/manual-activity",
  headers: { "Cache-Control": "no-store" },
});

export const manualActivity = userFactory
  .createApp()
  .post("/", guard, validate("json", manualActivityBody), async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const body = c.req.valid("json");
    await assertNotQaAdminWrite(db, me.id);
    // 과목 또는 영역 입력은 교과, 자율, 동아리, 진로 네 값으로 정규화해 넣는다. 스키마가 빈 값을 막아 null 은 오지 않는다.
    const group = normalizeActivityGroup(body.subjectGroup);
    if (!group) throw new Error("subjectGroup 이 비어 있어요.");
    // 학생당 직접 입력 행 수를 묶는다(growth/collect 의 업로드 한도와 같은 방식).
    if ((await countManual(db, me.id)) >= MANUAL_ACTIVITY_MAX) {
      throw new ProblemError(409, LIMIT_MESSAGE, MANUAL_ACTIVITY_ERROR.LIMIT);
    }
    const { data, error } = await db
      .from("activity_records")
      .insert({
        profile_id: me.id,
        source_program: "manual",
        status: "draft",
        grade_label: body.gradeLabel,
        semester: body.semester,
        subject_group: group.subjectGroup,
        subject: group.subject,
        topic: body.topic,
        concept: body.concept,
        method: body.method,
        result: body.result,
        limitation: body.limitation,
      })
      .select("id")
      .single();
    if (error || !data) {
      throw new Error(
        `activity_records 저장 실패: ${error?.message ?? "결과 없음"}`,
      );
    }
    // 동시 요청이 사전 조회를 함께 통과할 수 있어, insert 뒤 다시 세어 넘으면 방금 넣은 행을 되돌린다.
    if ((await countManual(db, me.id)) > MANUAL_ACTIVITY_MAX) {
      const { error: undoError } = await db
        .from("activity_records")
        .delete()
        .eq("id", data.id)
        .eq("profile_id", me.id)
        .eq("source_program", "manual");
      if (undoError) {
        throw new Error(`activity_records 되돌리기 실패: ${undoError.message}`);
      }
      throw new ProblemError(409, LIMIT_MESSAGE, MANUAL_ACTIVITY_ERROR.LIMIT);
    }
    return c.json({ id: data.id } satisfies z.output<
      typeof manualActivityResponse
    >);
  })
  .delete("/", guard, validate("json", manualActivityDeleteBody), async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const { id } = c.req.valid("json");
    await assertNotQaAdminWrite(db, me.id);
    const { error } = await db
      .from("activity_records")
      .delete()
      .eq("id", id)
      .eq("profile_id", me.id)
      .eq("source_program", "manual");
    if (error) throw new Error(`activity_records 삭제 실패: ${error.message}`);
    return c.json({} satisfies z.output<typeof manualActivityDeleteResponse>);
  })
  .all("/", methodNotAllowed("POST", "DELETE"));
