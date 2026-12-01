// GET /api/growth/parent-child?childId=<학생 uuid>
// Authorization: Bearer <access_token>
//
// 학부모가 자녀의 성장설계 화면(/mypage 자녀 리포트)을 열 때 연결 여부를 묻는다. 알림톡 링크로 바로 들어와도
// 화면이 회원유형과 연결을 스스로 판정할 수 있게 한다. 브라우저의 rpc fn_parent_children 호출을 옮긴 것이다.
//
//   200 { childName }          학부모 본인(parent_id)과 이 자녀(student_id)의 연결이 approved
//   400 VALIDATION_FAILED      childId 가 uuid 가 아님
//   403 NOT_LINKED             연결이 없거나 승인 전(pending), 철회된 연결, 학부모가 아닌 호출자
//
// fn_parent_children 은 호출자(auth.uid())의 연결만 돌려줬다. 서비스 롤로는 auth.uid() 가 없어 호출자를 직접 조건에 건다.
// 연결 판정은 성장설계 리포트 열람과 같은 assertParentOfChild 를 쓴다(api/_lib/growth/report/parentAccess.ts).

import type { z } from "zod";
import {
  PARENT_CHILD_ERROR,
  parentChildQuery,
  type parentChildResponse,
} from "../../../shared/growth/parent-child.js";
import {
  assertParentOfChild,
  NotLinkedError,
} from "../../_lib/growth/report/parentAccess.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";

const guard = user({
  unhandledMessage: "자녀 연결을 확인하지 못했어요.",
  logLabel: "growth/parent-child",
  headers: { "Cache-Control": "no-store" },
});

export const parentChild = userFactory
  .createApp()
  .get("/", guard, validate("query", parentChildQuery), async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const { childId } = c.req.valid("query");
    try {
      await assertParentOfChild(db, me.id, childId);
    } catch (error) {
      if (!(error instanceof NotLinkedError)) throw error;
      throw new ProblemError(403, error.message, PARENT_CHILD_ERROR.NOT_LINKED);
    }
    const { data, error } = await db
      .from("profiles")
      .select("name")
      .eq("id", childId)
      .maybeSingle();
    if (error) throw new Error(`자녀 이름 조회 실패: ${error.message}`);
    return c.json({
      childName: data?.name ?? null,
    } satisfies z.output<typeof parentChildResponse>);
  })
  .all("/", methodNotAllowed("GET"));
