// POST /api/console/teachers/import  { requestId, chunkIndex, mode: "overwrite" | "skip", rows: [{ name, phone, grade, group, className }] }
//
// 교사 엑셀 일괄 등록(W15). 클라이언트가 20행씩 나눠 보내고, 행 판정 9종은 서버가 다시 계산한다.
// 같은 (requestId, chunkIndex) 로 다시 보내면 새로 만들지 않고, 내용이 다르면 422 IDEMPOTENCY_KEY_MISMATCH 다(Idempotency-Key 와 같은 규칙). 임시 비밀번호는 응답에 한 번만 싣는다.
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import { TEACHER_ERROR } from "../../../../shared/console/contract.js";
import {
  importRequestSchema,
  type importResponseSchema,
} from "../../../../shared/console/teachers/import.js";
import { teacherDbProblem } from "../../../_lib/console/teacherAccounts.js";
import { runTeacherImport } from "../../../_lib/console/teacherImport.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "선생님을 일괄 등록하지 못했습니다.",
  logLabel: "[console/teachers/import]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersImport = consoleFactory
  .createApp()
  .post("/", guard, validate("json", importRequestSchema), async (c) => {
    const body = c.req.valid("json");

    let result: Awaited<ReturnType<typeof runTeacherImport>>;
    try {
      result = await runTeacherImport(
        {
          supabaseAdmin: c.var.supabaseAdmin,
          userId: c.var.userId,
          user: c.var.user,
          console: c.var.consoleActor,
        },
        body,
      );
    } catch (error) {
      throw teacherDbProblem(error) ?? error;
    }
    if (result.status === "request_id_in_use") {
      throw new ProblemError(
        409,
        "이미 다른 곳에서 쓴 요청 번호입니다. 새로 시도해 주세요.",
        TEACHER_ERROR.REQUEST_ID_IN_USE,
      );
    }
    if (result.status === "key_mismatch") {
      throw new ProblemError(
        422,
        "같은 요청 번호와 순번에 다른 내용을 보냈습니다. 새로 시도해 주세요.",
        TEACHER_ERROR.IDEMPOTENCY_KEY_MISMATCH,
      );
    }
    if (result.status === "in_progress") {
      throw new ProblemError(
        409,
        "같은 묶음을 처리하고 있습니다. 잠시 뒤 다시 시도해 주세요.",
        TEACHER_ERROR.IN_PROGRESS,
      );
    }
    return c.json(
      result.outcome satisfies z.output<typeof importResponseSchema>,
    );
  })
  .all("/", methodNotAllowed("POST"));
