// /api/admin/column-import: 원본 사이트(site.columnSourceUrl)의 칼럼 중 이 사이트에 없는 것을 보여 주고 복사한다.
// GET 은 목록, POST 는 한 건 복사다. 사진이 많은 칼럼이 있고 한 건의 실패가 다른 건에 닿지 않게 한 요청에 하나만 받는다.
// 요청 검증과 응답 모양은 packages/shared/column-import/contract.ts 를 따른다. 권한은 교육칼럼(galleries) 메뉴다.
// 이미 있는 행은 고치지 않는다. 같은 제목이 있으면(숨긴 행 포함) 같은 칼럼으로 본다.

import {
  COLUMN_IMPORT_CODE,
  columnImportBody,
  type columnImported,
  type columnImportList,
  columnSource,
} from "@winning/shared/column-import/contract.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { z } from "zod";
import { writeFailure } from "#api/_lib/admin-sections/query.js";
import { SECTIONS } from "#api/_lib/admin-sections/registry.js";
import { promoteForSave } from "#api/_lib/admin-uploads/promote.js";
import { must } from "#api/_lib/db/must.js";
import { SUPABASE_PAGE_ROWS } from "#api/_lib/db/pageRows.js";
import { addAuditDetail, admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { outboundFetch } from "#api/_lib/outbound.js";
import { siteConfigOrClosed } from "#api/_lib/site.js";
import type { createSupabaseAdmin } from "#api/_lib/supabaseAdmin.js";

const guard = admin({
  permission: { key: "galleries" },
  unhandledMessage: "칼럼 가져오기를 처리하지 못했습니다.",
  logLabel: "[admin/column-import]",
});

/** 이 배포의 원본 주소. 값이 없는 사이트에는 이 라우트가 없다. */
function sourceUrlOrNotFound() {
  const url = siteConfigOrClosed().columnSourceUrl;
  if (!url) throw notFound("페이지");
  return url;
}

async function readSource(baseUrl: string) {
  try {
    const response = await outboundFetch(`${baseUrl}/api/board/columns`, {
      direct: true,
      redirect: "error",
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`status ${response.status}`);
    }
    return columnSource.parse(await response.json()).items;
  } catch (error) {
    console.error("column source read failed:", error);
    throw new ProblemError(
      503,
      "원본 사이트의 칼럼을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
      COLUMN_IMPORT_CODE.SOURCE_UNAVAILABLE,
    );
  }
}

/** 이 사이트의 칼럼 제목 전부(숨긴 행 포함). */
async function readTitles(db: ReturnType<typeof createSupabaseAdmin>) {
  const titles = new Set<string>();
  for (let from = 0; ; from += SUPABASE_PAGE_ROWS) {
    const rows = must(
      await db
        .from("galleries")
        .select("title")
        .order("id")
        .range(from, from + SUPABASE_PAGE_ROWS - 1),
      "column titles read",
    ) as { title: string }[];
    for (const row of rows) titles.add(row.title);
    if (rows.length < SUPABASE_PAGE_ROWS) return titles;
  }
}

export const columnImport = adminFactory
  .createApp()
  .get("/", guard, async (c) => {
    const source = await readSource(sourceUrlOrNotFound());
    const titles = await readTitles(c.var.supabaseAdmin);
    const items = source
      .filter((row) => !titles.has(row.title))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map(({ id, title, category, created_at }) => ({
        id,
        title,
        category,
        created_at,
      }));
    return c.json({ items } satisfies z.output<typeof columnImportList>);
  })
  .post("/", guard, validate("json", columnImportBody), async (c) => {
    const source = await readSource(sourceUrlOrNotFound());
    const { id, publish } = c.req.valid("json");
    const found = source.find((item) => item.id === id);
    if (!found) {
      throw new ProblemError(
        404,
        "원본 사이트에서 칼럼을 찾을 수 없습니다.",
        PROBLEM_CODE.NOT_FOUND,
      );
    }
    const row: Record<string, unknown> = found;
    const same = must(
      await c.var.supabaseAdmin
        .from("galleries")
        .select("id")
        .eq("title", found.title)
        .limit(1),
      "column title check",
    ) as unknown[];
    if (same.length > 0) {
      throw new ProblemError(
        409,
        "같은 제목의 칼럼이 이미 있습니다.",
        COLUMN_IMPORT_CODE.ALREADY_EXISTS,
      );
    }
    // 조회수는 옮기지 않고(새 행은 0), 공개 목록이 쓰는 작성일은 원본 값을 지킨다.
    const payload = Object.fromEntries(
      [...SECTIONS.galleries.columns, "created_at"]
        .filter((column) => column !== "view_count" && column in row)
        .map((column) => [column, row[column]]),
    );
    // 공개 여부는 원본이 아니라 관리자가 고른 값이다. false 면 임시저장이다.
    payload.is_active = publish;
    // 원본의 image_url 은 이미 지워진 파일을 가리키기도 해서, image_urls 가 있으면 첫 항목을 대표 이미지로 쓴다.
    const [firstImage] = Array.isArray(payload.image_urls)
      ? payload.image_urls
      : [];
    if (typeof firstImage === "string") payload.image_url = firstImage;
    // 이미지를 먼저 옮기고, 복사에 실패하면 행을 넣지 않는다. 원본에서 이미 없어진 이미지는 원래 주소로 남는다.
    const local = await promoteForSave(
      c.var.supabaseAdmin,
      SECTIONS.galleries,
      payload,
    );
    const { data, error } = await c.var.supabaseAdmin
      .from("galleries")
      .insert(local)
      .select("id, title")
      .single();
    if (error) throw writeFailure(error, "column import");
    const { id: newId, title } = data;
    addAuditDetail(c, {
      targetId: newId,
      target: title,
      after: { publish },
    });
    return c.json(
      { id: newId, title } satisfies z.output<typeof columnImported>,
      201,
    );
  })
  .all("/", methodNotAllowed("GET", "POST"));
