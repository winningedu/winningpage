// /api/admin/premium-designations: 본사가 프리미엄 회원을 지정하고 기간, 계약 학부모를 고치고 해제한다(ADM-001, ADM-003).
// 권한은 premiumDesignations 메뉴다(ADM-015). 쓰기의 감사 로그는 DB 함수가 남겨 자동 감사 행을 끈다.

import {
  type DesignationClassList,
  type DesignationContact,
  type DesignationDetail,
  type DesignationList,
  type DesignationParentList,
  type DesignationStudentList,
  designationIdParams,
  designationListQuery,
  designationStudentParams,
  designationStudentQuery,
} from "@winning/shared/premium/designation.js";
import { admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  readClasses,
  readParents,
  searchStudents,
} from "#api/_lib/premium/designationOptions.js";
import {
  readDesignation,
  readDesignationContact,
  readDesignations,
} from "#api/_lib/premium/designations.js";

const permission = { key: "premiumDesignations" } as const;

const listGuard = admin({
  permission,
  unhandledMessage: "지정 목록을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations]",
});

const detailGuard = admin({
  permission,
  unhandledMessage: "지정 기록을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations/id]",
});
const contactGuard = admin({
  permission,
  unhandledMessage: "연락처를 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations/id/contact]",
  audit: { action: "unmask" },
});

const studentGuard = admin({
  permission,
  unhandledMessage: "회원을 검색하지 못했습니다.",
  logLabel: "[admin/premium-designations/students]",
});
const parentGuard = admin({
  permission,
  unhandledMessage: "학부모 목록을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations/students/id/parents]",
});
const classGuard = admin({
  permission,
  unhandledMessage: "반 목록을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations/classes]",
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
  .all("/", methodNotAllowed("GET"))
  // 아래 /:id 보다 먼저 걸어야 "students", "classes" 가 지정 id 로 읽히지 않는다.
  .get(
    "/students",
    studentGuard,
    validate("query", designationStudentQuery),
    async (c) =>
      c.json(
        (await searchStudents(
          c.var.supabaseAdmin,
          c.req.valid("query").q ?? "",
        )) satisfies DesignationStudentList,
      ),
  )
  .all("/students", methodNotAllowed("GET"))
  .get(
    "/students/:id/parents",
    parentGuard,
    validate("param", designationStudentParams),
    async (c) =>
      c.json(
        (await readParents(
          c.var.supabaseAdmin,
          c.req.valid("param").id,
        )) satisfies DesignationParentList,
      ),
  )
  .all("/students/:id/parents", methodNotAllowed("GET"))
  .get("/classes", classGuard, async (c) =>
    c.json(
      (await readClasses(c.var.supabaseAdmin)) satisfies DesignationClassList,
    ),
  )
  .all("/classes", methodNotAllowed("GET"))
  .get("/:id", detailGuard, validate("param", designationIdParams), async (c) =>
    c.json(
      (await readDesignation(
        c.var.supabaseAdmin,
        c.req.valid("param").id,
      )) satisfies DesignationDetail,
    ),
  )
  .all("/:id", methodNotAllowed("GET"))
  .get(
    "/:id/contact",
    contactGuard,
    validate("param", designationIdParams),
    async (c) =>
      c.json(
        (await readDesignationContact(
          c.var.supabaseAdmin,
          c.req.valid("param").id,
        )) satisfies DesignationContact,
      ),
  )
  .all("/:id/contact", methodNotAllowed("GET"));
