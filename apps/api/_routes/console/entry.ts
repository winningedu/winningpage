// GET /api/console/entry
//
// 컨설턴트의 지금 열린 진입. 없거나 진입 조건이 깨졌으면 { entry: null } 이다. 읽기만 하고 세션을 닫지 않는다.

import type { premiumEntryCurrentResponseSchema } from "@winning/shared/premium/entry.js";
import type { z } from "zod";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { loadEntry, requireHomeroom } from "#api/_lib/premium/entrySession.js";

const guard = consoleAuth({
  unhandledMessage: "학생 계정 진입을 확인하지 못했어요.",
  logLabel: "[console/entry]",
  headers: { "Cache-Control": "no-store" },
});

export const entryCurrent = consoleFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { supabaseAdmin: admin } = c.var;
    const userId = c.var.user.id;
    requireHomeroom(c.var.consoleActor.kind);
    const reply = (
      entry: z.output<typeof premiumEntryCurrentResponseSchema>["entry"],
    ) =>
      c.json({ entry } satisfies z.output<
        typeof premiumEntryCurrentResponseSchema
      >);

    const { data: open, error } = await admin
      .from("premium_entry_sessions")
      .select("id")
      .eq("consultant_id", userId)
      .is("ended_at", null)
      .maybeSingle();
    if (error) throw new Error("premium entry session lookup failed");
    if (!open) return reply(null);
    // 만료, 담당 반, 이용 기간, 계정 상태는 요청마다의 확인과 같은 함수가 본다.
    const { data: live, error: checkError } = await admin.rpc(
      "fn_premium_entry_student",
      { p_session: open.id, p_consultant: userId },
    );
    if (checkError) throw new Error("fn_premium_entry_student failed");
    if (!live?.[0]) return reply(null);
    return reply(await loadEntry(admin, userId, open.id));
  })
  .all("/", methodNotAllowed("GET"));
