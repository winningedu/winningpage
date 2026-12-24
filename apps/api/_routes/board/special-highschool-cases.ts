// GET /api/board/special-highschool-cases: 활성 특목고 합격사례. 계약은 packages/shared/board/admission-cases.ts.
// RLS 거울: special_highschool_cases_public_read (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import { allInOrder } from "@winning/core/concurrency/allInOrder.js";
import {
  SPECIAL_HS_PAGE_SIZE,
  SPECIAL_HS_TYPES,
  specialHighschoolCasesQuery,
  type specialHighschoolCasesResponse,
} from "@winning/shared/board/admission-cases.js";
import type { z } from "zod";
import { mustHave } from "#api/_lib/db/must.js";
import { readPage } from "#api/_lib/db/readPage.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const COLUMNS =
  "id, school_type, school_name, year, student_name, result_label, middle_school";

const guard = publicRoute({
  unhandledMessage: "특목고 합격사례를 불러오지 못했습니다.",
  logLabel: "board/special-highschool-cases",
});

export const specialHighschoolCases = publicFactory
  .createApp()
  .get(
    "/",
    guard,
    validate("query", specialHighschoolCasesQuery),
    async (c) => {
      const { page, type } = c.req.valid("query");
      const db = c.var.supabaseAdmin();
      const cases = (columns: string, head = false) =>
        db
          .from("special_highschool_cases")
          .select(columns, { count: "exact", head })
          .eq("is_active", true);
      const [result, counts] = await allInOrder(
        readPage<
          z.input<typeof specialHighschoolCasesResponse>["items"][number]
        >(
          (from, to) => {
            const all = cases(COLUMNS);
            return (type ? all.eq("school_type", type) : all)
              .order("sort_order", { ascending: true })
              .order("year", { ascending: false })
              .order("created_at", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to);
          },
          page,
          SPECIAL_HS_PAGE_SIZE,
          "special_highschool_cases",
        ),
        // 탭은 이 쪽의 행이 아니라 전체에서 정한다.
        allInOrder(
          ...SPECIAL_HS_TYPES.map((item) =>
            cases("id", true).eq("school_type", item),
          ),
        ),
      );
      const types = SPECIAL_HS_TYPES.filter((item, index) => {
        const read = counts[index];
        if (read?.error) throw read.error;
        return mustHave(read?.count, `special_highschool_cases ${item}`) > 0;
      });
      return c.json({ ...result, types } satisfies z.output<
        typeof specialHighschoolCasesResponse
      >);
    },
  )
  .all("/", methodNotAllowed("GET"));
