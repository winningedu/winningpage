// POST /api/console/coaching/print-log { studentId }
//
// 개인종합코칭 PDF 를 열 때 접근 로그를 남긴다(교 #234). 인쇄는 요청마다 한 번의 사건이라 멱등 키를 두지 않는다.
// 범위는 코칭 조회와 같다(담임은 현재 담당 학급, 학교 관리자와 대행은 기관 전체, 범위 밖은 404).
// 로그를 남기지 못하면 500 이라 화면은 인쇄 창을 열지 않는다.

import type { z } from "zod";
import {
  printLogRequestSchema,
  type printLogResponseSchema,
} from "../../../../shared/console/coaching/print-log.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { requireScopedEnrollment } from "../../../_lib/console/studentScope.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  // 데이터를 바꾸지 않는 POST 라 읽기 전용 대행에서도 연다(결정 116).
  allowReadOnlyProxy: true,
  unhandledMessage: "인쇄 기록을 남기지 못했습니다.",
  logLabel: "[console/coaching/print-log]",
  headers: { "Cache-Control": "no-store" },
});

export const coachingPrintLog = consoleFactory
  .createApp()
  .post("/", guard, validate("json", printLogRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const { studentId } = c.req.valid("json");
    await requireScopedEnrollment(c.var.supabaseAdmin, actor, studentId, {
      includeExtra: true,
    });

    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      { action: "export", resourceKey: "coachingPdf", targetId: studentId },
    );
    return c.json({} satisfies z.output<typeof printLogResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
