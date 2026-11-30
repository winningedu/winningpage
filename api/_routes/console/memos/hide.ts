// POST /api/console/memos/hide { memoId }
//
// W9d 메모 삭제. 작성자만 자기 메모를 화면에서 숨긴다(hidden_at). 행과 작성자, 시각은 남는다(교 #61, 결정 3).
// 작성자는 같은 교사이거나 같은 본사 대행 세션이다(결정 63). 다른 작성자의 메모는 403, 없거나 다른 기관의 메모는 404. 이미 숨긴 메모는 아무것도 바꾸지 않고 성공이다.

import type { z } from "zod";
import {
  memoHideRequestSchema,
  type memoHideResponseSchema,
} from "../../../../shared/console/memos/hide.js";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import {
  isMemoAuthor,
  memoAuthorOf,
  readMemos,
} from "../../../_lib/console/teacherMemos.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  unhandledMessage: "메모를 지우지 못했습니다.",
  logLabel: "[console/memos/hide]",
  headers: { "Cache-Control": "no-store" },
});

export const memosHide = consoleFactory
  .createApp()
  .post("/", guard, validate("json", memoHideRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { memoId } = c.req.valid("json");

    const author = memoAuthorOf(actor);
    if (!author) {
      throw new ProblemError(
        403,
        "메모를 지울 수 없습니다.",
        PROBLEM_CODE.FORBIDDEN,
      );
    }

    const [memo] = await readMemos(admin, (q) =>
      q.eq("tenant_id", actor.tenantId).eq("id", memoId),
    );
    if (!memo) {
      throw new ProblemError(
        404,
        "메모를 찾을 수 없습니다.",
        PROBLEM_CODE.NOT_FOUND,
      );
    }
    if (!isMemoAuthor(memo, actor)) {
      throw new ProblemError(
        403,
        "작성한 선생님만 지울 수 있어요.",
        PROBLEM_CODE.FORBIDDEN,
      );
    }
    if (memo.hidden_at !== null) {
      return c.json({} satisfies z.output<typeof memoHideResponseSchema>);
    }

    const { error } = await admin
      .from("teacher_memos")
      .update({ hidden_at: new Date().toISOString() })
      .eq("id", memoId)
      .eq(author.column, author.id);
    if (error) throw new Error("memo hide failed");

    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "update",
        resourceKey: "teacherMemo",
        targetId: memoId,
        meta: { studentId: memo.student_id, op: "hide" },
      },
    );
    return c.json({} satisfies z.output<typeof memoHideResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
