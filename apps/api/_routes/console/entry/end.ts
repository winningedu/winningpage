// POST /api/console/entry/end
//
// 컨설턴트의 열린 진입을 닫는다. 열린 것이 없어도 200 이다. 감사 기록(student_entry_end)은 fn_premium_entry_end 가 남긴다.

import type { premiumEntryEndResponseSchema } from "@winning/shared/premium/entry.js";
import type { z } from "zod";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { getClientIp } from "#api/_lib/phoneCode.js";
import { requireHomeroom } from "#api/_lib/premium/entrySession.js";

const guard = consoleAuth({
  unhandledMessage: "학생 계정에서 나가지 못했어요.",
  logLabel: "[console/entry/end]",
  headers: { "Cache-Control": "no-store" },
});

export const entryEnd = consoleFactory
  .createApp()
  .post("/", guard, async (c) => {
    const { supabaseAdmin: admin } = c.var;
    const userId = c.var.user.id;
    requireHomeroom(c.var.consoleActor.kind);
    const { data: sessionId, error } = await admin.rpc("fn_premium_entry_end", {
      p_consultant: userId,
      p_ip: getClientIp({ headers: nodeHeaders(c) }),
    });
    if (error) throw new Error("fn_premium_entry_end failed");
    return c.json({ ended: typeof sessionId === "string" } satisfies z.output<
      typeof premiumEntryEndResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
