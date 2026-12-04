// /api/admin/qna 아래 온라인문의 관리자 라우트. 관리자 앱(api/_routes/admin/app.ts)이 .route("/qna", qna) 로 붙인다.
// 요청 검증과 응답 모양은 shared/qna/admin.ts 를 따른다. 권한은 메뉴 qnaPosts(GET view, 쓰기 edit). 조회도 감사 행이 남는다.
//
// 글자 그대로인 경로(/assignees, /export)를 /posts/:id 계열보다 먼저 등록한다(검토 15 N13).
// 담당자 후보와 담당자 지정 검사는 같은 규칙이다: 본사 관리자 = admin_members 상태 active(기관 선생님은 teachers 표라 여기 없다).

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  type AdminQnaAssignees,
  type AdminQnaDetail,
  type AdminQnaExport,
  type AdminQnaList,
  adminAttachmentParams,
  adminExportQuery,
  adminListQuery,
} from "../../../shared/qna/admin.js";
import {
  postIdParams,
  QNA_PAGE_SIZE,
  type QnaIntro,
} from "../../../shared/qna/posts.js";
import {
  type AttachmentUrl,
  QNA_BUCKET,
  QNA_SIGNED_URL_SECONDS,
} from "../../../shared/qna/uploads.js";
import { admin } from "../../_lib/hono/admin.js";
import { adminFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";

interface DirectoryRow {
  profile_id: string;
  member_name: string | null;
}

interface PostRow {
  id: string;
  number: number;
  kind: AdminQnaList["items"][number]["kind"];
  title: string;
  author_name: string;
  status: AdminQnaList["items"][number]["status"];
  is_secret: boolean;
  hidden_at: string | null;
  deleted_at: string | null;
  redacted_at: string | null;
  answered_at: string | null;
  org_name: string | null;
  org_type: QnaIntro["orgType"] | null;
  contact_name: string | null;
  expected_users: number | null;
  assignee_id: string | null;
  created_at: string;
}

// 목록은 본문, 답변, 원문, 메모를 읽지 않는다(검토 14 N7).
const LIST_COLUMNS =
  "id, number, kind, title, author_name, status, is_secret, hidden_at, deleted_at, redacted_at, answered_at, org_name, org_type, contact_name, expected_users, assignee_id, created_at";

interface ExportRow extends PostRow {
  body: string;
  answer_body: string | null;
  author_org: string | null;
}

// 엑셀 행은 본문과 답변까지 읽되 가리기 전 원문과 관리자 메모는 읽지 않는다(계획 7 N10, 검토 15 N1).
const EXPORT_COLUMNS = `${LIST_COLUMNS}, body, answer_body, author_org`;

interface DetailRow extends ExportRow {
  answered_by: string | null;
  admin_memo: string | null;
  original_title: string | null;
  original_body: string | null;
  updated_at: string;
}

interface AttachmentRow {
  id: string;
  original_name: string;
  mime: AdminQnaDetail["attachments"][number]["mime"];
  byte_size: number;
  detached_at: string | null;
  created_at: string;
}

const DETAIL_COLUMNS = `${EXPORT_COLUMNS}, answered_by, admin_memo, original_title, original_body, updated_at`;

const ATTACHMENT_COLUMNS =
  "id, original_name, mime, byte_size, detached_at, created_at";

// Supabase 는 한 번에 1000행까지만 주므로 이 크기로 나눠 끝까지 읽는다.
const EXPORT_CHUNK = 1000;

/** 도입 문의 칸. 도입이 아니면 null(DB check 가 도입일 때만 채운다). */
function introOf(row: PostRow): QnaIntro | null {
  const { org_name, org_type, contact_name, expected_users } = row;
  if (
    row.kind !== "intro" ||
    org_name === null ||
    org_type === null ||
    contact_name === null ||
    expected_users === null
  ) {
    return null;
  }
  return {
    orgName: org_name,
    orgType: org_type,
    contactName: contact_name,
    expectedUsers: expected_users,
  };
}

const listGuard = admin({
  permission: { key: () => "qnaPosts" },
  unhandledMessage: "온라인문의 목록을 불러오지 못했습니다.",
  logLabel: "[admin/qna/posts]",
});
// 프로필 id 들의 이름을 한 번에 읽는다(담당자, 답변자. 글마다 읽지 않는다).
async function profileNames(
  db: SupabaseClient,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await db
    .from("profiles")
    .select("id, name")
    .in("id", [...new Set(ids)]);
  if (error) throw new Error(`qna db ${error.code}`);
  return new Map(
    ((data ?? []) as { id: string; name: string | null }[]).flatMap((row) =>
      row.name ? [[row.id, row.name] as const] : [],
    ),
  );
}

const exportGuard = admin({
  permission: { key: () => "qnaPosts" },
  unhandledMessage: "온라인문의 내려받기 자료를 불러오지 못했습니다.",
  logLabel: "[admin/qna/export]",
});
const detailGuard = admin({
  permission: { key: () => "qnaPosts" },
  unhandledMessage: "온라인문의를 불러오지 못했습니다.",
  logLabel: "[admin/qna/posts/id]",
});
const attachmentGuard = admin({
  permission: { key: () => "qnaPosts" },
  unhandledMessage: "첨부 주소를 만들지 못했습니다.",
  logLabel: "[admin/qna/posts/id/attachments]",
});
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
  .all("/assignees", methodNotAllowed("GET"))
  .get(
    "/export",
    exportGuard,
    validate("query", adminExportQuery),
    async (c) => {
      const { kind, status } = c.req.valid("query");
      const db = c.var.supabaseAdmin;
      const rows: ExportRow[] = [];
      for (let from = 0; ; from += EXPORT_CHUNK) {
        let query = db.from("qna_posts").select(EXPORT_COLUMNS);
        if (kind) query = query.eq("kind", kind);
        if (status) query = query.eq("status", status);
        const { data, error } = await query
          .order("created_at", { ascending: false })
          .order("number", { ascending: false })
          .range(from, from + EXPORT_CHUNK - 1);
        if (error) throw new Error(`qna db ${error.code}`);
        const chunk = (data ?? []) as ExportRow[];
        rows.push(...chunk);
        if (chunk.length < EXPORT_CHUNK) break;
      }

      const names = await profileNames(
        db,
        rows.flatMap((row) => (row.assignee_id ? [row.assignee_id] : [])),
      );
      return c.json({
        items: rows.map((row) => ({
          number: row.number,
          kind: row.kind,
          status: row.status,
          title: row.title,
          body: row.body,
          authorName: row.author_name,
          authorOrg: row.author_org,
          isSecret: row.is_secret,
          hidden: row.hidden_at !== null,
          deleted: row.deleted_at !== null,
          redacted: row.redacted_at !== null,
          intro: introOf(row),
          answerBody: row.answer_body,
          answeredAt: row.answered_at
            ? new Date(row.answered_at).toISOString()
            : null,
          assigneeName: row.assignee_id
            ? (names.get(row.assignee_id) ?? null)
            : null,
          createdAt: new Date(row.created_at).toISOString(),
        })),
      } satisfies AdminQnaExport);
    },
  )
  .all("/export", methodNotAllowed("GET"))
  .get("/posts", listGuard, validate("query", adminListQuery), async (c) => {
    const { kind, status, page } = c.req.valid("query");
    const db = c.var.supabaseAdmin;
    const from = (page - 1) * QNA_PAGE_SIZE;
    let query = db.from("qna_posts").select(LIST_COLUMNS, { count: "exact" });
    if (kind) query = query.eq("kind", kind);
    if (status) query = query.eq("status", status);
    const { data, error, count } = await query
      .order("created_at", { ascending: false })
      .order("number", { ascending: false })
      .range(from, from + QNA_PAGE_SIZE - 1);
    if (error) throw new Error(`qna db ${error.code}`);
    const rows = (data ?? []) as PostRow[];

    const names = await profileNames(
      db,
      rows.flatMap((row) => (row.assignee_id ? [row.assignee_id] : [])),
    );
    return c.json({
      items: rows.map((row) => ({
        id: row.id,
        number: row.number,
        kind: row.kind,
        title: row.title,
        authorName: row.author_name,
        status: row.status,
        isSecret: row.is_secret,
        hidden: row.hidden_at !== null,
        deleted: row.deleted_at !== null,
        redacted: row.redacted_at !== null,
        answered: row.answered_at !== null,
        intro: introOf(row),
        assigneeName: row.assignee_id
          ? (names.get(row.assignee_id) ?? null)
          : null,
        createdAt: new Date(row.created_at).toISOString(),
      })),
      total: count ?? 0,
      page,
      pageSize: QNA_PAGE_SIZE,
    } satisfies AdminQnaList);
  })
  .all("/posts", methodNotAllowed("GET"))
  .get(
    "/posts/:id",
    detailGuard,
    validate("param", postIdParams),
    async (c) => {
      const { id } = c.req.valid("param");
      const db = c.var.supabaseAdmin;
      const { data, error } = await db
        .from("qna_posts")
        .select(DETAIL_COLUMNS)
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(`qna db ${error.code}`);
      const row = data as DetailRow | null;
      if (!row) throw notFound("문의");

      const [files, names] = await Promise.all([
        db
          .from("qna_attachments")
          .select(ATTACHMENT_COLUMNS)
          .eq("post_id", id)
          .order("created_at"),
        profileNames(db, row.answered_by ? [row.answered_by] : []),
      ]);
      if (files.error) throw new Error(`qna db ${files.error.code}`);
      const iso = (value: string | null) =>
        value === null ? null : new Date(value).toISOString();
      return c.json({
        id: row.id,
        number: row.number,
        kind: row.kind,
        status: row.status,
        title: row.title,
        body: row.body,
        isSecret: row.is_secret,
        authorName: row.author_name,
        authorOrg: row.author_org,
        intro: introOf(row),
        answer:
          row.answer_body !== null && row.answered_at !== null
            ? {
                body: row.answer_body,
                answeredAt: new Date(row.answered_at).toISOString(),
                answeredByName: row.answered_by
                  ? (names.get(row.answered_by) ?? null)
                  : null,
              }
            : null,
        adminMemo: row.admin_memo,
        assigneeId: row.assignee_id,
        hiddenAt: iso(row.hidden_at),
        redactedAt: iso(row.redacted_at),
        original:
          row.original_title !== null && row.original_body !== null
            ? { title: row.original_title, body: row.original_body }
            : null,
        deletedAt: iso(row.deleted_at),
        createdAt: new Date(row.created_at).toISOString(),
        // 낙관적 잠금 토큰이라 DB 문자열 그대로 준다.
        updatedAt: row.updated_at,
        attachments: ((files.data ?? []) as AttachmentRow[]).map((file) => ({
          id: file.id,
          originalName: file.original_name,
          mime: file.mime,
          byteSize: file.byte_size,
          detached: file.detached_at !== null,
          createdAt: new Date(file.created_at).toISOString(),
        })),
      } satisfies AdminQnaDetail);
    },
  )
  .all("/posts/:id", methodNotAllowed("GET"))
  .get(
    "/posts/:id/attachments/:attId",
    attachmentGuard,
    validate("param", adminAttachmentParams),
    async (c) => {
      const { id, attId } = c.req.valid("param");
      const db = c.var.supabaseAdmin;
      // 그 글에 붙은 첨부만. 대기 첨부(post_id null)와 다른 글 첨부는 없는 것이다.
      const { data, error } = await db
        .from("qna_attachments")
        .select("path, original_name")
        .eq("id", attId)
        .eq("post_id", id)
        .maybeSingle();
      if (error) throw new Error(`qna db ${error.code}`);
      const file = data as { path: string; original_name: string } | null;
      if (!file) throw notFound("첨부");
      const signed = await db.storage
        .from(QNA_BUCKET)
        .createSignedUrl(file.path, QNA_SIGNED_URL_SECONDS, {
          download: file.original_name,
        });
      if (signed.error || !signed.data) throw new Error("qna sign failed");
      return c.json({ url: signed.data.signedUrl } satisfies AttachmentUrl);
    },
  )
  .all("/posts/:id/attachments/:attId", methodNotAllowed("GET"));
