// /api/console/materials: 컨설턴트의 자료함(MTR-004, RPT-001~007). 담임만, 담당 학생만.

import {
  type PremiumMaterial,
  type PremiumUploadUrl,
  premiumMaterialCreateSchema,
  premiumUploadUrlRequestSchema,
} from "@winning/shared/premium/materials.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { getClientIp } from "#api/_lib/phoneCode.js";
import {
  assertAssigned,
  assertConsultant,
} from "#api/_lib/premium/consultant.js";
import {
  completeMaterialUpload,
  createMaterialUploadUrl,
} from "#api/_lib/premium/materialUpload.js";

const headers = { "Cache-Control": "no-store" };
const uploadUrlGuard = consoleAuth({
  unhandledMessage: "올리기 주소를 만들지 못했습니다.",
  logLabel: "[console/materials/upload-url]",
  headers,
});
const createGuard = consoleAuth({
  unhandledMessage: "자료를 올리지 못했습니다.",
  logLabel: "[console/materials]",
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
        c.var.userId,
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
      await assertAssigned(db, c.var.userId, input.studentId);
      const material = await completeMaterialUpload(
        db,
        { userId: c.var.userId, ip: getClientIp({ headers: c.req.header() }) },
        input,
      );
      return c.json(material satisfies PremiumMaterial, 201);
    },
  )
  .all("/", methodNotAllowed("POST"));
