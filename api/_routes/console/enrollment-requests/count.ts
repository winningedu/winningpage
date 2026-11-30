// GET /api/console/enrollment-requests/count
//
// W13 배지 숫자. 범위 안의 열린 학적 변경 신청 수다. 담임은 자기 학급으로 오는 신청만,
// 학교 관리자와 본사 대행은 기관 전체를 센다. 숫자만 돌려주므로 감사 로그는 남기지 않는다.

import type { z } from "zod";
import type { countResponseSchema } from "../../../../shared/console/enrollment-requests/count.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";

const guard = consoleAuth({
  unhandledMessage: "신청 수를 불러오지 못했습니다.",
  logLabel: "[console/enrollment-requests/count]",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentRequestsCount = consoleFactory
  .createApp()
  .get("/", guard, async (c) => {
    const actor = c.var.consoleActor;

    // scopeQuery 와 같은 범위(기관, 담임이면 도착 학급). 빌더 타입을 넘기면 타입 깊이 한계를 넘어 여기서 직접 건다.
    const pending = c.var.supabaseAdmin
      .from("enrollment_changes")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .eq("tenant_id", actor.tenantId);
    const { count, error } =
      actor.kind === "homeroom"
        ? await pending.in("to_class_id", actor.classIds)
        : await pending;
    if (error || count === null) throw new Error("pending count failed");

    return c.json({ count } satisfies z.output<typeof countResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
