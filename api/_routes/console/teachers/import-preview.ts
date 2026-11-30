// POST /api/console/teachers/import-preview  { rows: [{ name, phone, grade, group, className }] }
//
// 교사 엑셀 미리보기(W15, 교 #123). 행 판정 9종만 계산해 돌려주고 아무것도 쓰지 않는다(감사 로그도 없다).
// 파일 안 학급 중복이 청크를 넘어 보이도록 파일 전체를 한 번에 판정한다. 적용(import)은 같은 규칙으로 다시 계산한다.
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import {
  importPreviewRequestSchema,
  type importPreviewResponseSchema,
} from "../../../../shared/console/teachers/import-preview.js";
import { previewTeacherImport } from "../../../_lib/console/teacherImport.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  // 데이터를 바꾸지 않는 POST 라 읽기 전용 대행에서도 연다(결정 116).
  allowReadOnlyProxy: true,
  consoleRole: "schoolAdmin",
  unhandledMessage: "미리보기를 만들지 못했습니다.",
  logLabel: "[console/teachers/import-preview]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersImportPreview = consoleFactory
  .createApp()
  .post("/", guard, validate("json", importPreviewRequestSchema), async (c) => {
    const { rows } = c.req.valid("json");
    return c.json({
      rows: await previewTeacherImport(
        c.var.supabaseAdmin,
        c.var.consoleActor.tenantId,
        rows,
      ),
    } satisfies z.output<typeof importPreviewResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
