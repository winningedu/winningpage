// /api/admin/qna 아래 온라인문의 관리자 라우트. 관리자 앱(api/_routes/admin/app.ts)이 .route("/qna", qna) 로 붙인다.
// 요청 검증과 응답 모양은 shared/qna/admin.ts 를 따른다. 권한은 메뉴 qnaPosts(GET view, 쓰기 edit). 조회도 감사 행이 남는다.
//
// 글자 그대로인 경로(/assignees, /export)를 /posts/:id 계열보다 먼저 등록한다(검토 15 N13).
// 담당자 후보와 담당자 지정 검사는 같은 규칙이다: 본사 관리자 = admin_members 상태 active(기관 선생님은 teachers 표라 여기 없다).

import type { AdminQnaAssignees } from "../../../shared/qna/admin.js";
import { admin } from "../../_lib/hono/admin.js";
import { adminFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";

interface DirectoryRow {
  profile_id: string;
  member_name: string | null;
}

const assigneesGuard = admin({
  permission: { key: () => "qnaPosts" },
  unhandledMessage: "담당자 후보를 불러오지 못했습니다.",
  logLabel: "[admin/qna/assignees]",
});

export const qna = adminFactory
  .createApp()
  .get("/assignees", assigneesGuard, async (c) => {
    const { data, error } = await c.var.supabaseAdmin
      .from("admin_member_directory")
      .select("profile_id, member_name")
      .eq("status", "active")
      .order("member_name");
    if (error) throw new Error(`qna db ${error.code}`);
    const items = ((data ?? []) as DirectoryRow[]).flatMap((row) =>
      row.member_name ? [{ id: row.profile_id, name: row.member_name }] : [],
    );
    return c.json({ items } satisfies AdminQnaAssignees);
  })
  .all("/assignees", methodNotAllowed("GET"));
