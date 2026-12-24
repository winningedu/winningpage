// /api/admin/premium-materials: 본사가 프리미엄 자료를 올리고, 보고, 내려받고, 지운다. 권한은 premiumDesignations 메뉴다.

import {
  type PremiumDownload,
  type PremiumMaterial,
  type PremiumMaterialList,
  type PremiumUploadUrl,
  premiumMaterialCreateSchema,
  premiumMaterialParams,
  premiumMaterialsQuery,
  premiumUploadUrlRequestSchema,
} from "@winning/shared/premium/materials.js";
import { addAuditDetail, admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { getClientIp } from "#api/_lib/phoneCode.js";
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
import { assertNotProxy } from "#api/_lib/premium/proxy.js";

const PERMISSION = { key: "premiumDesignations" } as const;

// 주소 발급은 바뀌는 것이 없어 감사 행을 남기지 않는다.
const uploadUrlGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "올리기 주소를 만들지 못했습니다.",
  logLabel: "[admin/premium-materials/upload-url]",
  audit: false,
});

// 올리기 감사 행은 DB 함수가 남긴다.
const createGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "자료를 등록하지 못했습니다.",
  logLabel: "[admin/premium-materials]",
  audit: false,
});

const listGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "자료를 불러오지 못했습니다.",
  logLabel: "[admin/premium-materials]",
});
const downloadGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "내려받기 주소를 만들지 못했습니다.",
  logLabel: "[admin/premium-materials/id/download]",
});
const deleteGuard = admin({
  permission: PERMISSION,
  unhandledMessage: "자료를 지우지 못했습니다.",
  logLabel: "[admin/premium-materials/id]",
});

export const premiumMaterials = adminFactory
  .createApp()
  .post(
    "/upload-url",
    uploadUrlGuard,
    validate("json", premiumUploadUrlRequestSchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const userId = c.var.userId as string;
      await assertNotProxy(db, userId);
      return c.json(
        (await createMaterialUploadUrl(
          db,
          userId,
          c.req.valid("json").fileName,
        )) satisfies PremiumUploadUrl,
        201,
      );
    },
  )
  .all("/upload-url", methodNotAllowed("POST"))
  .post(
    "/",
    createGuard,
    validate("json", premiumMaterialCreateSchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const userId = c.var.userId as string;
      await assertNotProxy(db, userId);
      return c.json(
        (await completeMaterialUpload(
          db,
          { userId, ip: getClientIp({ headers: c.req.header() }) },
          c.req.valid("json"),
        )) satisfies PremiumMaterial,
        201,
      );
    },
  )
  .get("/", listGuard, validate("query", premiumMaterialsQuery), async (c) => {
    const { studentId } = c.req.valid("query");
    addAuditDetail(c, { targetId: studentId });
    const items = await listMaterials(c.var.supabaseAdmin, studentId);
    return c.json({ items } satisfies PremiumMaterialList);
  })
  .all("/", methodNotAllowed("GET", "POST"))
  .get(
    "/:id/download",
    downloadGuard,
    validate("param", premiumMaterialParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const material = await findMaterial(db, c.req.valid("param").id);
      addAuditDetail(c, { targetId: material.student_id });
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
      const { id } = c.req.valid("param");
      await assertNotProxy(db, c.var.userId as string);
      const material = await findMaterial(db, id);
      // 접근 로그의 대상은 회원이다. 파일 이름은 남기지 않는다.
      addAuditDetail(c, { targetId: material.student_id });
      await hideMaterial(db, id);
      return c.body(null, 204);
    },
  )
  .all("/:id", methodNotAllowed("DELETE"));
