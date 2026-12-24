// GET /api/premium/access: 요청한 사람의 프리미엄 회원 판정. 로그인한 누구나 읽는다.

import type { premiumAccessSchema } from "@winning/shared/premium/access.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { readPremiumAccess } from "#api/_lib/premium/access.js";

const guard = user({
  unhandledMessage: "회원 정보를 불러오지 못했어요.",
  logLabel: "[premium/access]",
  headers: { "Cache-Control": "no-store" },
});

export const access = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const result = await readPremiumAccess(c.var.supabaseAdmin, c.var.user.id);
    return c.json(result satisfies z.input<typeof premiumAccessSchema>, 200);
  })
  .all("/", methodNotAllowed("GET"));
