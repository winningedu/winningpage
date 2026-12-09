// GET  /api/console/memos?studentId=            학생의 메모 목록(W9 메모 패널)
// POST /api/console/memos { studentId, body, requestId }   메모 저장
//
// 열람(숨긴 것 제외, 최신순): 담임은 담당 학급 학생의 현재 학년도 메모만 본다(교 #61, 교 #118 (2)).
// 학교 관리자는 자기 현재 학년도 메모와 지난 학년도 메모 전부를 본다. 지난 학년도 메모는 학교 관리자만 본다.
// 본사 대행은 학교 관리자처럼 같은 대행 세션에서 쓴 현재 학년도 메모와 지난 학년도 메모 전부를 본다(결정 63). 열 때마다 열람 기록을 남기고(결정 66)
// 남기지 못하면 500 이다. 학생과 학부모에게는 이 라우트도 테이블도 열려 있지 않다.
// 저장: 작성자는 교사이고 본사 대행 중이면 대행 세션이다(결정 63). 같은 작성자의 같은 requestId 는 한 줄만 남는다(UNIQUE).
// 같은 내용이면 저장된 메모를 그대로 돌려주고 감사 로그는 더하지 않으며, 내용이 다르면 422 IDEMPOTENCY_KEY_MISMATCH 다(Idempotency-Key 와 같은 규칙). 범위 밖 학생은 404.

import type { z } from "zod";
import { MEMO_ERROR } from "../../../shared/console/contract.js";
import {
  memoSaveRequestSchema,
  type memoSaveResponseSchema,
  memosQuerySchema,
  type memosResponseSchema,
} from "../../../shared/console/memos.js";
import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import { writeConsoleAuditLog } from "../../_lib/console/audit.js";
import { loadTenant } from "../../_lib/console/directory.js";
import { requireScopedEnrollment } from "../../_lib/console/studentScope.js";
import {
  isMemoAuthor,
  loadAuthorNames,
  memoAuthorOf,
  readMemos,
  toMemoItem,
} from "../../_lib/console/teacherMemos.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";

const guard = consoleAuth({
  unhandledMessage: "메모를 처리하지 못했습니다.",
  logLabel: "[console/memos]",
  headers: { "Cache-Control": "no-store" },
});

export const memos = consoleFactory
  .createApp()
  .get("/", guard, validate("query", memosQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { studentId } = c.req.valid("query");
    await requireScopedEnrollment(admin, actor, studentId);

    const [rows, { schoolYear }] = await Promise.all([
      readMemos(admin, (q) =>
        q.eq("tenant_id", actor.tenantId).eq("student_id", studentId),
      ),
      loadTenant(admin, actor.tenantId),
    ]);
    const visible = rows
      .filter((r) => r.hidden_at === null)
      .filter((r) => {
        // 학년도 값을 채우기 전 행(NULL)은 현재 학년도로 읽는다.
        const year = r.school_year ?? schoolYear;
        return actor.kind === "homeroom"
          ? year === schoolYear
          : year < schoolYear || isMemoAuthor(r, actor);
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const names = await loadAuthorNames(
      admin,
      actor.tenantId,
      visible.map((r) => r.author_teacher_id),
    );
    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      { action: "view", resourceKey: "teacherMemoList", targetId: studentId },
    );
    return c.json({
      memos: visible.map((r) => toMemoItem(r, actor, names)),
    } satisfies z.output<typeof memosResponseSchema>);
  })
  .post("/", guard, validate("json", memoSaveRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { studentId, body: text, requestId } = c.req.valid("json");
    const author = memoAuthorOf(actor);
    if (!author) {
      throw new ProblemError(
        403,
        "메모를 쓸 수 없습니다.",
        PROBLEM_CODE.FORBIDDEN,
      );
    }
    await requireScopedEnrollment(admin, actor, studentId);
    const { schoolYear } = await loadTenant(admin, actor.tenantId);

    const { error } = await admin.from("teacher_memos").insert({
      tenant_id: actor.tenantId,
      student_id: studentId,
      [author.column]: author.id,
      body: text,
      request_id: requestId,
      school_year: schoolYear,
    });
    const replay = error?.code === "23505";
    if (error && !replay) throw new Error("memo insert failed");

    const [saved] = await readMemos(admin, (q) =>
      q
        .eq("tenant_id", actor.tenantId)
        .eq(author.column, author.id)
        .eq("request_id", requestId),
    );
    if (!saved) throw new Error("memo read back failed");
    if (replay && (saved.student_id !== studentId || saved.body !== text)) {
      throw new ProblemError(
        422,
        "같은 요청 번호로 다른 내용을 보냈어요.",
        MEMO_ERROR.IDEMPOTENCY_KEY_MISMATCH,
      );
    }
    if (!replay) {
      await writeConsoleAuditLog(
        { ...c.var, console: actor },
        {
          action: "update",
          resourceKey: "teacherMemo",
          targetId: saved.id,
          meta: { studentId, op: "create" },
        },
      );
    }
    const names = await loadAuthorNames(admin, actor.tenantId, [
      saved.author_teacher_id,
    ]);
    return c.json({
      memo: toMemoItem(saved, actor, names),
    } satisfies z.output<typeof memoSaveResponseSchema>);
  })
  .all("/", methodNotAllowed("GET", "POST"));
