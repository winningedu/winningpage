// POST /api/console/enrollment/export  { classCount }
//
// W7 엑셀 출력 기록(교 #227). 파일은 브라우저가 만들고(집계만, 교 #40) 서버는 출력할 때마다 접근 로그만 남긴다.
// 출력마다 한 줄이 쌓이는 기록이라 같은 요청을 다시 보내면 한 줄이 더 쌓인다(출력 횟수가 곧 로그 횟수).

import type { z } from "zod";
import {
  exportRequestSchema,
  type exportResponseSchema,
} from "../../../../shared/console/enrollment/export.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  // 데이터를 바꾸지 않는 POST 라 읽기 전용 대행에서도 연다(결정 116).
  allowReadOnlyProxy: true,
  consoleRole: "schoolAdmin",
  unhandledMessage: "출력 기록을 남기지 못했습니다.",
  logLabel: "[console/enrollment/export]",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentExport = consoleFactory
  .createApp()
  .post("/", guard, validate("json", exportRequestSchema), async (c) => {
    const { classCount } = c.req.valid("json");

    await writeConsoleAuditLog(
      { ...c.var, console: c.var.consoleActor },
      { action: "export", resourceKey: "enrollment", rowCount: classCount },
    );
    return c.json({} satisfies z.output<typeof exportResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
