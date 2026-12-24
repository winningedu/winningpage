// /api/admin/mentor-applications 루트 경로. 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/mentor-applications", mentorApplications) 로 붙인다.
// 하위 경로(/:id, /:id/proof-url)는 아직 라우터가 받는다.
//
// GET /api/admin/mentor-applications
// GET /api/admin/mentor-applications/export
//
// 멘토 신청 목록 { items, total }, 최신순 20건씩. 목록의 연락처는 가리고, export 는 다운로드 권한으로 원본을 주며 download 기록을 남긴다. 이 화면은 읽기와 상태 변경만 한다(등록, 삭제 라우트 없음).
// 권한: 메뉴 mentorApplications(view). 응답 모양은 packages/shared/mentor-application/contract.ts 를 따른다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_PAGE_SIZE } from "@winning/shared/common/pagination.js";
import {
  type MentorApplicationExport,
  type MentorApplicationList,
  mentorApplicationExportQuery,
  mentorApplicationListQuery,
} from "@winning/shared/mentor-application/contract.js";
import { fetchAllRows } from "#api/_lib/console/paging.js";
import { keywordOr } from "#api/_lib/db/koreanPattern.js";
import { readPage } from "#api/_lib/db/readPage.js";
import { addAuditDetail, admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { maskApplication } from "#api/_lib/mentor-application/mask.js";

const guard = admin({
  permission: { key: "mentorApplications" },
  unhandledMessage: "멘토 신청 내역을 처리하지 못했어요.",
  logLabel: "[admin/mentor-applications]",
});

const exportGuard = admin({
  permission: { key: "mentorApplications", level: "download" },
  audit: { action: "download" },
  unhandledMessage: "멘토 신청 내역을 내려받지 못했어요.",
  logLabel: "[admin/mentor-applications/export]",
});

// 화면의 열 설정(apps/web/src/pages/admin/configs/member.ts 의 멘토 신청 columns)을 따른다.
// 내보내기는 전 신청을 한 응답에 보내므로 쓰지 않는 열은 싣지 않는다(Vercel 응답 상한 4.5MB).
const LIST_COLUMNS = "id, name, university, major, phone, status, created_at";

// 가리는 열(전화)은 뒤 4자리만 찾고 이메일은 찾지 않는다.
function applicationQuery(supabase: SupabaseClient, q = "") {
  let query = supabase
    .from("mentor_applications")
    .select(LIST_COLUMNS, { count: "exact" });
  const search = keywordOr(q, {
    text: ["name", "university", "major"],
    phone: "phone",
  });
  if (search) query = query.or(search);
  return query.order("created_at", { ascending: false }).order("id");
}

async function readApplications(supabase: SupabaseClient, q?: string) {
  const rows = await fetchAllRows((from, to) =>
    applicationQuery(supabase, q).range(from, to),
  );
  // 덩어리를 읽는 사이 새 신청이 들어오면 앞 덩어리의 행이 다시 온다.
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}

export const mentorApplications = adminFactory
  .createApp()
  .get("/", guard, validate("query", mentorApplicationListQuery), async (c) => {
    const { q, page } = c.req.valid("query");
    const { items, total } = await readPage<
      MentorApplicationList["items"][number]
    >(
      (from, to) => applicationQuery(c.var.supabaseAdmin, q).range(from, to),
      page,
      DEFAULT_PAGE_SIZE,
      "mentor_applications",
    );
    return c.json({
      items: items.map(maskApplication),
      total,
    } satisfies MentorApplicationList);
  })
  .all("/", methodNotAllowed("GET"))
  .get(
    "/export",
    exportGuard,
    validate("query", mentorApplicationExportQuery),
    async (c) => {
      const { q } = c.req.valid("query");
      const items = await readApplications(c.var.supabaseAdmin, q);
      addAuditDetail(c, { rowCount: items.length });
      return c.json({ items } satisfies MentorApplicationExport);
    },
  )
  .all("/export", methodNotAllowed("GET"));
