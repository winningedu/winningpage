// POST /api/console/entry/start  { studentId, service }
//
// 담임 컨설턴트가 담당 학생의 계정 진입을 연다. 컨설턴트의 앞 세션은 DB 함수가 닫으므로 다시 보내도 열린 세션은 하나다.
// 감사 기록(student_entry_start)은 fn_premium_entry_start 가 남긴다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  type premiumEntryResponseSchema,
  premiumEntryStartRequestSchema,
} from "@winning/shared/premium/entry.js";
import type { z } from "zod";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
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
      const { supabaseAdmin: admin } = c.var;
      const userId = c.var.user.id;
      requireHomeroom(c.var.consoleActor.kind);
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
      // 담당 반, 지정, 이용 기간, 계정 상태 가운데 무엇이 깨졌는지는 알리지 않는다. 다른 기관의 학생도 여기서 걸린다.
      if (error?.code === "42501") {
        throw new ProblemError(
          403,
          "지금은 이 학생 계정에 들어갈 수 없어요.",
          PROBLEM_CODE.FORBIDDEN,
        );
      }
      if (error?.code === "WC190") {
        throw new ProblemError(
          400,
          "들어갈 학생과 서비스를 확인해 주세요.",
          PROBLEM_CODE.VALIDATION_FAILED,
        );
      }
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
