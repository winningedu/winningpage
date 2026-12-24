// /api/premium/materials: 학생과 계약 학부모의 자료함(RPT-001~003, RPT-005). 올리기와 지우기는 없다.

import {
  type PremiumDownload,
  type PremiumMaterialList,
  premiumMaterialParams,
  premiumViewedMaterialsQuery,
} from "@winning/shared/premium/materials.js";
import {
  type PremiumMaterialSummary,
  premiumViewedSummaryQuery,
} from "@winning/shared/premium/rounds.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { premiumMember, readViewedStudent } from "#api/_lib/premium/access.js";
import { readMaterialSummary } from "#api/_lib/premium/materialSummary.js";
import {
  createDownloadUrl,
  findMaterial,
  listMaterials,
} from "#api/_lib/premium/materials.js";
import {
  assertParentMayView,
  countVisible,
  parentVisibleMaterials,
} from "#api/_lib/premium/parentMaterials.js";
import { readPremiumSchoolYear } from "#api/_lib/premium/rounds.js";

const headers = { "Cache-Control": "no-store" };
const listGuard = user({
  unhandledMessage: "자료를 불러오지 못했어요.",
  logLabel: "[premium/materials]",
  headers,
});
const summaryGuard = user({
  unhandledMessage: "자료 요약을 불러오지 못했어요.",
  logLabel: "[premium/materials/summary]",
  headers,
});
const downloadGuard = user({
  unhandledMessage: "내려받기 주소를 만들지 못했어요.",
  logLabel: "[premium/materials/id/download]",
  headers,
});

export const materials = userFactory
  .createApp()
  .get(
    "/",
    listGuard,
    premiumMember(),
    validate("query", premiumViewedMaterialsQuery),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { studentId, parentId } = await readViewedStudent(
        db,
        c.var.user.id,
        c.req.valid("query").studentId,
      );
      const all = await listMaterials(db, studentId);
      const items = parentId
        ? await parentVisibleMaterials(db, parentId, studentId, all)
        : all;
      return c.json({ items } satisfies PremiumMaterialList);
    },
  )
  .all("/", methodNotAllowed("GET"))
  .get(
    "/summary",
    summaryGuard,
    premiumMember(),
    validate("query", premiumViewedSummaryQuery),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const query = c.req.valid("query");
      const { studentId, parentId } = await readViewedStudent(
        db,
        c.var.user.id,
        query.studentId,
      );
      const summary = await readMaterialSummary(
        db,
        studentId,
        query.schoolYear ?? (await readPremiumSchoolYear(db, studentId)),
      );
      const body = parentId
        ? countVisible(
            summary,
            await parentVisibleMaterials(
              db,
              parentId,
              studentId,
              await listMaterials(db, studentId),
            ),
          )
        : summary;
      return c.json(body satisfies PremiumMaterialSummary);
    },
  )
  .all("/summary", methodNotAllowed("GET"))
  .get(
    "/:id/download",
    downloadGuard,
    premiumMember(),
    validate("param", premiumMaterialParams),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const material = await findMaterial(db, c.req.valid("param").id);
      const { studentId, parentId } = await readViewedStudent(
        db,
        c.var.user.id,
        material.student_id,
      );
      if (parentId) {
        await assertParentMayView(db, parentId, studentId, material.created_at);
      }
      const url = await createDownloadUrl(db, material);
      return c.json({ url } satisfies PremiumDownload);
    },
  )
  .all("/:id/download", methodNotAllowed("GET"));
