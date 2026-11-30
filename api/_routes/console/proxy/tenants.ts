// GET /api/console/proxy/tenants
//
// W5a 학교 고르기 목록. 대행을 시작할 수 있는 본사 관리자만 읽는다(teacherConsoleProxy view 이상, 읽기 전용 대행은 view 로 열린다).
// 기관 전체 목록은 숫자가 작아 검색은 화면이 한다. 소속 미지정 기관(is_catch_all)은 뺀다.

import type { z } from "zod";
import type { proxyTenantsResponseSchema } from "../../../../shared/console/proxy/tenants.js";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import { hasProxyViewPermission } from "../../../_lib/console/proxy.js";
import { userFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { user } from "../../../_lib/hono/user.js";

const guard = user({
  unhandledMessage: "기관 목록을 불러오지 못했습니다.",
  logLabel: "[console/proxy/tenants]",
  headers: { "Cache-Control": "no-store" },
});

export const proxyTenants = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { supabaseAdmin: admin, user: me } = c.var;
    if (!(await hasProxyViewPermission(admin, me.id))) {
      throw new ProblemError(
        403,
        "대행 권한이 없습니다.",
        PROBLEM_CODE.FORBIDDEN,
      );
    }
    const { data, error } = await admin
      .from("tenants")
      .select("id, code, name")
      .eq("is_catch_all", false)
      .order("name");
    if (error || !data) throw new Error("tenants read failed");
    return c.json({
      tenants: data.map((t) => ({ id: t.id, code: t.code, name: t.name })),
    } satisfies z.output<typeof proxyTenantsResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
