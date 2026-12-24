// POST /api/console/entry/end  { sessionId }
//
// 컨설턴트의 열린 진입이 보낸 것과 같으면 닫는다. 아니면 닫지 않고 200 ended: false 다.
// 감사 기록(student_entry_end)은 fn_premium_entry_end 가 남긴다.

import {
  premiumEntryEndRequestSchema,
  type premiumEntryEndResponseSchema,
} from "@winning/shared/premium/entry.js";
import type { z } from "zod";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import { getClientIp } from "#api/_lib/phoneCode.js";
import { requireHomeroom } from "#api/_lib/premium/entrySession.js";

const guard = consoleAuth({
  unhandledMessage: "학생 계정에서 나가지 못했어요.",
  logLabel: "[console/entry/end]",
  headers: { "Cache-Control": "no-store" },
});

export const entryEnd = consoleFactory
  .createApp()
  .post(
    "/",
    guard,
    validate("json", premiumEntryEndRequestSchema),
    async (c) => {
      const { supabaseAdmin: admin } = c.var;
      const userId = c.var.user.id;
      requireHomeroom(c.var.consoleActor.kind);
      const reply = (ended: boolean) =>
        c.json({ ended } satisfies z.output<
          typeof premiumEntryEndResponseSchema
        >);

      const { data: open, error: openError } = await admin
        .from("premium_entry_sessions")
        .select("id")
        .eq("consultant_id", userId)
        .is("ended_at", null)
        .maybeSingle();
      if (openError) throw new Error("premium entry session lookup failed");
      // 확인과 닫기 사이에 새 진입이 열리면 그것이 닫힌다. 막으려면 DB 함수가 id 를 받아야 한다.
      if (open?.id !== c.req.valid("json").sessionId) return reply(false);
      const { data: closed, error } = await admin.rpc("fn_premium_entry_end", {
        p_consultant: userId,
        p_ip: getClientIp({ headers: nodeHeaders(c) }),
      });
      if (error) throw new Error("fn_premium_entry_end failed");
      return reply(typeof closed === "string");
    },
  )
  .all("/", methodNotAllowed("POST"));
