// GET /api/console/proxy/tenants          전체 보기 목록(입구 가드, 기관 바꾸기 선택 상자).
// GET /api/console/proxy/tenants/search   W5a 학교 고르기의 검색과 쪽 나눔(?page&q, 이름과 소속코드).
//
// 학교 고르기 목록. 대행을 시작할 수 있는 본사 관리자만 읽는다(teacherConsoleProxy view 이상, 읽기 전용 대행은 view 로 열린다).
// 소속 미지정 기관(is_catch_all)은 뺀다.

import {
  PROXY_TENANTS_PAGE_SIZE,
  type ProxyTenant,
  type ProxyTenantsPage,
  type proxyTenantsResponseSchema,
  proxyTenantsSearchQuery,
} from "@winning/shared/console/proxy/tenants.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { z } from "zod";
import { fetchAllRows } from "#api/_lib/console/paging.js";
import { hasProxyViewPermission } from "#api/_lib/console/proxy.js";
import { keywordOr } from "#api/_lib/db/koreanPattern.js";
import { readPage } from "#api/_lib/db/readPage.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = user({
  unhandledMessage: "기관 목록을 불러오지 못했습니다.",
  logLabel: "[console/proxy/tenants]",
  headers: { "Cache-Control": "no-store" },
});

async function assertProxyViewer(
  admin: Parameters<typeof hasProxyViewPermission>[0],
  userId: string,
) {
  if (!(await hasProxyViewPermission(admin, userId))) {
    throw new ProblemError(
      403,
      "대행 권한이 없습니다.",
      PROBLEM_CODE.FORBIDDEN,
    );
  }
}

export const proxyTenants = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { supabaseAdmin: admin, user: me } = c.var;
    await assertProxyViewer(admin, me.id);
    const data = await fetchAllRows((from, to) =>
      admin
        .from("tenants")
        .select("id, code, name")
        .eq("is_catch_all", false)
        .order("name")
        .order("id")
        .range(from, to),
    );
    return c.json({
      tenants: data.map((t) => ({ id: t.id, code: t.code, name: t.name })),
    } satisfies z.output<typeof proxyTenantsResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"))
  .get(
    "/search",
    guard,
    validate("query", proxyTenantsSearchQuery),
    async (c) => {
      const { supabaseAdmin: admin, user: me } = c.var;
      await assertProxyViewer(admin, me.id);
      const { page, q } = c.req.valid("query");
      const keyword = keywordOr(q ?? "", { text: ["name", "code"] });
      const { items, total } = await readPage<ProxyTenant>(
        (from, to) => {
          const read = admin
            .from("tenants")
            .select("id, code, name", { count: "exact" })
            .eq("is_catch_all", false)
            .order("name")
            .order("id");
          return (keyword ? read.or(keyword) : read).range(from, to);
        },
        page,
        PROXY_TENANTS_PAGE_SIZE,
        "tenants",
      );
      return c.json({ items, total } satisfies ProxyTenantsPage);
    },
  )
  .all("/search", methodNotAllowed("GET"));
