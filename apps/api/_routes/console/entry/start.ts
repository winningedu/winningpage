// POST /api/console/entry/start  { studentId, service }
//
// 담임 컨설턴트가 담당 학생의 계정 진입을 연다. 컨설턴트의 앞 세션은 DB 함수가 닫으므로 다시 보내도 열린 세션은 하나다.
// 감사 기록(student_entry_start)은 fn_premium_entry_start 가 남긴다.

import {
  type premiumEntryResponseSchema,
  premiumEntryStartRequestSchema,
} from "@winning/shared/premium/entry.js";
import type { z } from "zod";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import { getClientIp } from "#api/_lib/phoneCode.js";
import { loadEntry, requireHomeroom } from "#api/_lib/premium/entrySession.js";

const guard = consoleAuth({
  unhandledMessage: "학생 계정으로 들어가지 못했어요.",
  logLabel: "[console/entry/start]",
  headers: { "Cache-Control": "no-store" },
});

export const entryStart = consoleFactory
  .createApp()
  .post(
    "/",
    guard,
    validate("json", premiumEntryStartRequestSchema),
    async (c) => {
      const { supabaseAdmin: admin, userId } = c.var;
      requireHomeroom(c.var.consoleActor);
      const { studentId, service } = c.req.valid("json");
      const { data: sessionId, error } = await admin.rpc(
        "fn_premium_entry_start",
        {
          p_consultant: userId,
          p_ip: getClientIp({ headers: nodeHeaders(c) }),
          p_student: studentId,
          p_service: service,
        },
      );
      if (error || typeof sessionId !== "string") {
        throw new Error("fn_premium_entry_start failed");
      }
      const entry = await loadEntry(admin, userId, sessionId);
      return c.json(
        entry satisfies z.output<typeof premiumEntryResponseSchema>,
      );
    },
  )
  .all("/", methodNotAllowed("POST"));
