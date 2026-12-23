// GET /api/student-profile/name
// Authorization: Bearer <access_token>
//
// 성장설계, 심화탐구, 자기평가 셸 사이드바의 학생 이름. profiles 본인 행의 name 이다(브라우저 RLS "본인 행 읽기" 와 같은 범위).
// 응답 200 { name } (packages/shared/student-profile/contract.ts), 없거나 비면 null. 읽기만 하므로 HEAD 도 GET 과 같다.

import type { studentNameResponse } from "@winning/shared/student-profile/contract.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";

const guard = user({
  unhandledMessage: "학생 이름을 불러오지 못했습니다.",
  logLabel: "student-profile/name",
  headers: { "Cache-Control": "no-store" },
});

export const name = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var.supabaseAdmin
      .from("profiles")
      .select("name")
      .eq("id", c.var.user.id)
      .maybeSingle();
    if (error) throw error;
    const value: unknown = data?.name;
    const trimmed = typeof value === "string" ? value.trim() : "";
    return c.json({
      name: trimmed === "" ? null : trimmed,
    } satisfies z.output<typeof studentNameResponse>);
  })
  .all("/", methodNotAllowed("GET"));
