// /api/console/materials: 컨설턴트의 자료함(MTR-004, RPT-001~007). 담임만, 담당 학생만.

import {
  type PremiumAssignedStudentList,
  type PremiumDownload,
  type PremiumMaterial,
  type PremiumMaterialList,
  type PremiumUploadUrl,
  premiumAssignedStudentsQuery,
  premiumMaterialCreateSchema,
  premiumMaterialParams,
  premiumMaterialsQuery,
  premiumUploadUrlRequestSchema,
} from "@winning/shared/premium/materials.js";
import {
  type PremiumMaterialSummary,
  premiumStudentSummaryQuery,
} from "@winning/shared/premium/rounds.js";
import { writeConsoleAuditLog } from "#api/_lib/console/audit.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { getClientIp } from "#api/_lib/phoneCode.js";
import {
  assertAssigned,
  assertConsultant,
  searchAssignedStudents,
} from "#api/_lib/premium/consultant.js";
import { readMaterialSummary } from "#api/_lib/premium/materialSummary.js";
import {
  createDownloadUrl,
  findMaterial,
  hideMaterial,
  listMaterials,
} from "#api/_lib/premium/materials.js";
import {
  completeMaterialUpload,
  createMaterialUploadUrl,
} from "#api/_lib/premium/materialUpload.js";
import { readPremiumSchoolYear } from "#api/_lib/premium/rounds.js";

const headers = { "Cache-Control": "no-store" };
const uploadUrlGuard = consoleAuth({
  unhandledMessage: "올리기 주소를 만들지 못했어요.",
  logLabel: "[console/materials/upload-url]",
  headers,
});
const createGuard = consoleAuth({
  unhandledMessage: "자료를 올리지 못했어요.",
  logLabel: "[console/materials]",
  headers,
});

const listGuard = consoleAuth({
  unhandledMessage: "자료를 불러오지 못했어요.",
  logLabel: "[console/materials]",
  headers,
});
const studentsGuard = consoleAuth({
  unhandledMessage: "학생을 찾지 못했어요.",
  logLabel: "[console/materials/students]",
  headers,
});
const summaryGuard = consoleAuth({
  unhandledMessage: "자료 요약을 불러오지 못했어요.",
  logLabel: "[console/materials/summary]",
  headers,
});
const downloadGuard = consoleAuth({
  unhandledMessage: "내려받기 주소를 만들지 못했어요.",
  logLabel: "[console/materials/id/download]",
  headers,
});
const deleteGuard = consoleAuth({
  unhandledMessage: "자료를 지우지 못했어요.",
  logLabel: "[console/materials/id]",
  headers,
});

export const materials = consoleFactory
  .createApp()
  .post(
    "/upload-url",
    uploadUrlGuard,
    validate("json", premiumUploadUrlRequestSchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      await assertConsultant(db, c.var.consoleActor);
      const body = await createMaterialUploadUrl(
        db,
        c.var.user.id,
        c.req.valid("json").fileName,
      );
      return c.json(body satisfies PremiumUploadUrl, 201);
    },
  )
  .all("/upload-url", methodNotAllowed("POST"))
  .post(
    "/",
    createGuard,
    validate("json", premiumMaterialCreateSchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const input = c.req.valid("json");
      await assertConsultant(db, c.var.consoleActor);
      await assertAssigned(db, c.var.user.id, input.studentId);
      const material = await completeMaterialUpload(
        db,
        { userId: c.var.user.id, ip: getClientIp({ headers: c.req.header() }) },
        input,
      );
      return c.json(material satisfies PremiumMaterial, 201);
    },
  )
  .get("/", listGuard, validate("query", premiumMaterialsQuery), async (c) => {
    const db = c.var.supabaseAdmin;
    const { studentId } = c.req.valid("query");
    await assertConsultant(db, c.var.consoleActor);
    await assertAssigned(db, c.var.user.id, studentId);
    const items = await listMaterials(db, studentId);
    return c.json({ items } satisfies PremiumMaterialList);
  })
  .all("/", methodNotAllowed("GET", "POST"))
  .get(
    "/students",
    studentsGuard,
    validate("query", premiumAssignedStudentsQuery),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const actor = c.var.consoleActor;
      await assertConsultant(db, actor);
      const body = await searchAssignedStudents(
        db,
        actor,
        c.req.valid("query").q ?? "",
      );
      return c.json(body satisfies PremiumAssignedStudentList);
    },
  )
  .all("/students", methodNotAllowed("GET"))
  .get(
    "/summary",
    summaryGuard,
    validate("query", premiumStudentSummaryQuery),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { studentId, schoolYear } = c.req.valid("query");
      await assertConsultant(db, c.var.consoleActor);
      await assertAssigned(db, c.var.user.id, studentId);
      const body = await readMaterialSummary(
        db,
        studentId,
        schoolYear ?? (await readPremiumSchoolYear(db, studentId)),
      );
      return c.json(body satisfies PremiumMaterialSummary);
    },
  )
  .all("/summary", methodNotAllowed("GET"))
  .get(
    "/:id/download",
    downloadGuard,
    validate("param", premiumMaterialParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      await assertConsultant(db, c.var.consoleActor);
      const material = await findMaterial(db, c.req.valid("param").id);
      await assertAssigned(db, c.var.user.id, material.student_id);
      // 기록에 실패하면 주소를 주지 않는다. 파일 이름은 남기지 않고 대상은 학생이다.
      await writeConsoleAuditLog(
        { ...c.var, console: c.var.consoleActor },
        {
          action: "view",
          resourceKey: "premiumDesignations",
          targetId: material.student_id,
          meta: { material_id: c.req.valid("param").id },
        },
      );
      const url = await createDownloadUrl(db, material);
      return c.json({ url } satisfies PremiumDownload);
    },
  )
  .all("/:id/download", methodNotAllowed("GET"))
  .delete(
    "/:id",
    deleteGuard,
    validate("param", premiumMaterialParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const actor = c.var.consoleActor;
      const { id } = c.req.valid("param");
      await assertConsultant(db, actor);
      const material = await findMaterial(db, id);
      await assertAssigned(db, c.var.user.id, material.student_id);
      // 숨기기 전에 기록한다. 파일 이름은 남기지 않고 대상은 학생이다.
      await writeConsoleAuditLog(
        { ...c.var, console: actor },
        {
          action: "delete",
          resourceKey: "premiumDesignations",
          targetId: material.student_id,
          meta: { material_id: id },
        },
      );
      await hideMaterial(db, id);
      return c.body(null, 204);
    },
  )
  .all("/:id", methodNotAllowed("DELETE"));
