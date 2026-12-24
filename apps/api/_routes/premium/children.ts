// GET /api/premium/children
//
// 계약 학부모가 고를 수 있는 자녀. 학생에게는 빈 목록이다.

import type { premiumChildrenSchema } from "@winning/shared/premium/myServices.js";
import type { z } from "zod";
import { mustRead } from "#api/_lib/db/must.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import {
  listContractChildren,
  premiumMember,
} from "#api/_lib/premium/access.js";

const guard = user({
  unhandledMessage: "자녀 목록을 불러오지 못했어요.",
  logLabel: "[premium/children]",
  headers: { "Cache-Control": "no-store" },
});

export const children = userFactory
  .createApp()
  .get("/", guard, premiumMember(), async (c) => {
    const db = c.var.supabaseAdmin;
    const ids = await listContractChildren(db, c.var.user.id);
    const profiles = await mustRead<{ id: string; name: string | null }[]>(
      db.from("profiles").select("id, name").in("id", ids).order("name"),
      "premium children",
    );
    return c.json(
      {
        children: profiles.map(({ id, name }) => ({ id, name: name ?? "" })),
      } satisfies z.output<typeof premiumChildrenSchema>,
      200,
    );
  })
  .all("/", methodNotAllowed("GET"));
