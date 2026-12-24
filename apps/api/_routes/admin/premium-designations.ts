// /api/admin/premium-designations: 본사가 프리미엄 회원을 지정하고 기간, 계약 학부모를 고치고 해제한다(ADM-001, ADM-003).
// 권한은 premiumDesignations 메뉴다(ADM-015). 쓰기의 감사 로그는 DB 함수가 남겨 자동 감사 행을 끈다.

import {
  type DesignationList,
  designationListQuery,
} from "@winning/shared/premium/designation.js";
import { admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { readDesignations } from "#api/_lib/premium/designations.js";

const permission = { key: "premiumDesignations" } as const;

const listGuard = admin({
  permission,
  unhandledMessage: "지정 목록을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations]",
});

export const premiumDesignations = adminFactory
  .createApp()
  .get("/", listGuard, validate("query", designationListQuery), async (c) =>
    c.json(
      (await readDesignations(
        c.var.supabaseAdmin,
        c.req.valid("query").page,
      )) satisfies DesignationList,
    ),
  )
  .all("/", methodNotAllowed("GET"));
