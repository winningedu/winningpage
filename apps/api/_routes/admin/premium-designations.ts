// /api/admin/premium-designations: 본사가 프리미엄 회원을 지정하고 기간, 계약 학부모를 고치고 해제한다(ADM-001, ADM-003).
// 권한은 premiumDesignations 메뉴다(ADM-015). 지정 쓰기의 감사 로그는 DB 함수가 남겨 자동 감사 행을 끈다.

import {
  type DesignationClassList,
  type DesignationContact,
  type DesignationCreated,
  type DesignationDetail,
  type DesignationList,
  type DesignationParentList,
  type DesignationReleased,
  type DesignationStudentList,
  type DesignationUpdated,
  designationCreateSchema,
  designationIdParams,
  designationListQuery,
  designationReleaseSchema,
  designationStudentParams,
  designationStudentQuery,
  designationUpdateSchema,
} from "@winning/shared/premium/designation.js";
import {
  type PremiumMaterialSummary,
  premiumOptionSchema,
  premiumRoundsSchema,
  premiumSummaryQuery,
} from "@winning/shared/premium/rounds.js";
import { addAuditDetail, admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { getClientIp } from "#api/_lib/phoneCode.js";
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
import {
  designate,
  releaseDesignation,
  updateDesignation,
} from "#api/_lib/premium/designationWrites.js";
import { readMaterialSummary } from "#api/_lib/premium/materialSummary.js";
import { assertNotProxy } from "#api/_lib/premium/proxy.js";
import {
  createRounds,
  readPremiumSchoolYear,
  setOptionStatus,
} from "#api/_lib/premium/rounds.js";

type Actor = Parameters<typeof releaseDesignation>[1];

const PERMISSION = { key: "premiumDesignations" } as const;

const listGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "지정 목록을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations]",
});

const detailGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "지정 기록을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations/id]",
});
const contactGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "연락처를 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations/id/contact]",
  audit: { action: "unmask" },
});

const studentGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "회원을 검색하지 못했습니다.",
  logLabel: "[admin/premium-designations/students]",
});
const parentGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "학부모 목록을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations/students/id/parents]",
});
const classGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "반 목록을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations/classes]",
});

const summaryGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "자료 현황을 불러오지 못했습니다.",
  logLabel: "[admin/premium-designations/students/id/summary]",
});

// 회차와 옵션은 DB 함수가 아니라 표에 바로 써서 자동 감사 행을 남긴다.
const roundsGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "회차를 만들지 못했습니다.",
  logLabel: "[admin/premium-designations/students/id/rounds]",
});

const optionsGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "옵션 신청을 바꾸지 못했습니다.",
  logLabel: "[admin/premium-designations/students/id/options]",
});

const actorOf = (userId: string, headers: Record<string, string>): Actor => ({
  userId,
  ip: getClientIp({ headers }),
});

// 감사 행은 DB 함수가 바꾼 값과 함께 남겨 자동 감사 행은 끈다.
const createGuard = admin({
  permission: PERMISSION,
  audit: false,
  unhandledMessage: "지정하지 못했습니다.",
  logLabel: "[admin/premium-designations/create]",
});

const updateGuard = admin({
  permission: PERMISSION,
  audit: false,
  unhandledMessage: "저장하지 못했습니다.",
  logLabel: "[admin/premium-designations/update]",
});

const releaseGuard = admin({
  permission: PERMISSION,
  audit: false,
  unhandledMessage: "해제하지 못했습니다.",
  logLabel: "[admin/premium-designations/id/release]",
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
  .post(
    "/",
    createGuard,
    validate("json", designationCreateSchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      await assertNotProxy(db, c.var.userId as string);
      return c.json(
        (await designate(
          db,
          actorOf(c.var.userId as string, c.req.header()),
          c.req.valid("json"),
        )) satisfies DesignationCreated,
        201,
      );
    },
  )
  .all("/", methodNotAllowed("GET", "POST"))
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
  .get(
    "/students/:id/summary",
    summaryGuard,
    validate("param", designationStudentParams),
    validate("query", premiumSummaryQuery),
    async (c) => {
      const { id } = c.req.valid("param");
      const current = await readPremiumSchoolYear(c.var.supabaseAdmin, id);
      // 접근 로그의 대상은 학생이다.
      addAuditDetail(c, { targetId: id });
      return c.json(
        (await readMaterialSummary(
          c.var.supabaseAdmin,
          id,
          c.req.valid("query").schoolYear ?? current,
        )) satisfies PremiumMaterialSummary,
      );
    },
  )
  .all("/students/:id/summary", methodNotAllowed("GET"))
  .post(
    "/students/:id/rounds",
    roundsGuard,
    validate("param", designationStudentParams),
    validate("json", premiumRoundsSchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const { schoolYear, rounds } = c.req.valid("json");
      addAuditDetail(c, { targetId: id, after: { schoolYear, rounds } });
      await assertNotProxy(db, c.var.userId as string);
      await readPremiumSchoolYear(db, id);
      await createRounds(db, id, schoolYear, rounds);
      return c.json(
        (await readMaterialSummary(
          db,
          id,
          schoolYear,
        )) satisfies PremiumMaterialSummary,
      );
    },
  )
  .all("/students/:id/rounds", methodNotAllowed("POST"))
  .put(
    "/students/:id/options",
    optionsGuard,
    validate("param", designationStudentParams),
    validate("json", premiumOptionSchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const { schoolYear, item, status } = c.req.valid("json");
      addAuditDetail(c, {
        targetId: id,
        after: { schoolYear, item, status },
      });
      await assertNotProxy(db, c.var.userId as string);
      await readPremiumSchoolYear(db, id);
      await setOptionStatus(db, id, schoolYear, item, status);
      return c.json(
        (await readMaterialSummary(
          db,
          id,
          schoolYear,
        )) satisfies PremiumMaterialSummary,
      );
    },
  )
  .all("/students/:id/options", methodNotAllowed("PUT"))
  .get("/classes", classGuard, async (c) =>
    c.json(
      (await readClasses(c.var.supabaseAdmin)) satisfies DesignationClassList,
    ),
  )
  .all("/classes", methodNotAllowed("GET"))
  .get(
    "/:id",
    detailGuard,
    validate("param", designationIdParams),
    async (c) => {
      const detail = await readDesignation(
        c.var.supabaseAdmin,
        c.req.valid("param").id,
      );
      // 접근 로그의 대상은 회원이라 지정 기록 id 대신 학생 id 를 남긴다.
      addAuditDetail(c, { targetId: detail.studentId });
      return c.json(detail satisfies DesignationDetail);
    },
  )
  .put(
    "/:id",
    updateGuard,
    validate("param", designationIdParams),
    validate("json", designationUpdateSchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      await assertNotProxy(db, c.var.userId as string);
      return c.json(
        (await updateDesignation(
          db,
          actorOf(c.var.userId as string, c.req.header()),
          c.req.valid("param").id,
          c.req.valid("json"),
        )) satisfies DesignationUpdated,
      );
    },
  )
  .all("/:id", methodNotAllowed("GET", "PUT"))
  .post(
    "/:id/release",
    releaseGuard,
    validate("param", designationIdParams),
    validate("json", designationReleaseSchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      await assertNotProxy(db, c.var.userId as string);
      return c.json(
        (await releaseDesignation(
          db,
          actorOf(c.var.userId as string, c.req.header()),
          c.req.valid("param").id,
          c.req.valid("json").version,
        )) satisfies DesignationReleased,
      );
    },
  )
  .all("/:id/release", methodNotAllowed("POST"))
  .get(
    "/:id/contact",
    contactGuard,
    validate("param", designationIdParams),
    async (c) => {
      const { studentId, phone } = await readDesignationContact(
        c.var.supabaseAdmin,
        c.req.valid("param").id,
      );
      addAuditDetail(c, { targetId: studentId });
      return c.json({ phone } satisfies DesignationContact);
    },
  )
  .all("/:id/contact", methodNotAllowed("GET"));
