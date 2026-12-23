// /api/admin/mentor-applications 루트 경로. 관리자 앱(api/_routes/admin/app.ts)이 .route("/mentor-applications", mentorApplications) 로 붙인다.
// 하위 경로(/:id, /:id/proof-url)는 아직 라우터가 받는다.
//
// GET /api/admin/mentor-applications
// GET /api/admin/mentor-applications/export
//
// 멘토 신청 목록 { items }, 최신순. 목록의 연락처는 가리고, export 는 다운로드 권한으로 원본을 주며 download 기록을 남긴다. 이 화면은 읽기와 상태 변경만 한다(등록, 삭제 라우트 없음).
// 권한: 메뉴 mentorApplications(view). 응답 모양은 shared/mentor-application/contract.ts 를 따른다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "#api/_lib/console/paging.js";
import { addAuditDetail, admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { maskApplication } from "#api/_lib/mentor-application/mask.js";
import type { MentorApplicationList } from "#shared/mentor-application/contract.js";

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

async function readApplications(supabase: SupabaseClient) {
  return fetchAllRows((from, to) =>
    supabase
      .from("mentor_applications")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

export const mentorApplications = adminFactory
  .createApp()
  .get("/", guard, async (c) => {
    const rows = await readApplications(c.var.supabaseAdmin);
    return c.json({
      items: rows.map(maskApplication),
    } satisfies MentorApplicationList);
  })
  .all("/", methodNotAllowed("GET"))
  .get("/export", exportGuard, async (c) => {
    const items = await readApplications(c.var.supabaseAdmin);
    addAuditDetail(c, { rowCount: items.length });
    return c.json({ items } satisfies MentorApplicationList);
  })
  .all("/export", methodNotAllowed("GET"));
