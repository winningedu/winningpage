// GET /api/diagnosis/student-name
// Authorization: Bearer <access_token>
//
// 로그인한 본인의 프로필 이름. 저장 리포트에 이름이 없을 수 있어 PDF 파일명에 쓴다(FreeDiagnosisReport).
// 옛 브라우저 호출(profiles select name)을 옮긴 것이다. 행 범위는 RLS 정책 profiles_select_own(auth.uid() = id)과 같아 본인 행만 읽는다.
// 계약은 packages/shared/diagnosis/student-name.ts.

import type { studentNameResponse } from "@winning/shared/diagnosis/student-name.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";

const guard = user({
  unhandledMessage: "이름을 불러오지 못했습니다.",
  logLabel: "diagnosis/student-name",
  headers: { "Cache-Control": "no-store" },
});

export const studentName = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var.supabaseAdmin
      .from("profiles")
      .select("name")
      .eq("id", c.var.user.id)
      .maybeSingle();
    if (error) throw error;

    const name = data?.name?.trim() ? data.name : null;
    return c.json({ name } satisfies z.output<typeof studentNameResponse>);
  })
  .all("/", methodNotAllowed("GET"));
