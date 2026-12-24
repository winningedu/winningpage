// /api/admin/qna 아래 온라인문의 관리자 라우트. 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/qna", qna) 로 붙인다.
// 요청 검증과 응답 모양은 packages/shared/qna/admin.ts 를 따른다. 권한은 메뉴 qnaPosts(GET view, 쓰기 edit). 조회도 감사 행이 남는다.
//
// 글자 그대로인 경로(/assignees, /export)를 /posts/:id 계열보다 먼저 등록한다(검토 15 N13).
// 담당자 후보와 담당자 지정 검사는 같은 규칙이다: 본사 관리자 = admin_members 상태 active(기관 선생님은 teachers 표라 여기 없다).

import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  type AdminQnaAlertRecipients,
  type AdminQnaAnswerSaved,
  type AdminQnaAssignees,
  type AdminQnaDetail,
  type AdminQnaExport,
  type AdminQnaList,
  type AdminQnaSaved,
  adminAlertRecipientsBody,
  adminAnswerBody,
  adminAssigneeBody,
  adminAttachmentParams,
  adminExportQuery,
  adminListQuery,
  adminMemoBody,
  adminRedactBody,
  adminStatusBody,
  adminVersionBody,
  QNA_ADMIN_ERROR,
  type QnaAnswerNotice,
} from "@winning/shared/qna/admin.js";
import {
  postIdParams,
  QNA_PAGE_SIZE,
  type QnaIntro,
} from "@winning/shared/qna/posts.js";
import {
  type AttachmentUrl,
  QNA_BUCKET,
  QNA_SIGNED_URL_SECONDS,
} from "@winning/shared/qna/uploads.js";
import { CONSULT_ALERT_RECIPIENTS_KEY } from "#api/_lib/consult/notify.js";
import { SUPABASE_PAGE_ROWS } from "#api/_lib/db/pageRows.js";
import { readPage } from "#api/_lib/db/readPage.js";
import { admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { VALIDATION_FAILED_MESSAGE } from "#api/_lib/httpResponse.js";
import { notifyQnaAnswered } from "#api/_lib/qna/notify.js";

interface DirectoryColumns {
  profile_id: string;
  member_name: string | null;
}

interface PostColumns {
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

interface ExportColumns extends PostColumns {
  body: string;
  answer_body: string | null;
  author_org: string | null;
}

interface DetailColumns extends ExportColumns {
  answered_by: string | null;
  admin_memo: string | null;
  original_title: string | null;
  original_body: string | null;
  updated_at: string;
}

interface AttachmentColumns {
  id: string;
  original_name: string;
  mime: AdminQnaDetail["attachments"][number]["mime"];
  byte_size: number;
  detached_at: string | null;
  created_at: string;
}

/** 화면이 받은 updated_at 과 같을 때만 쓰는 조건에 더하는 열 조건. */
interface SaveGuard {
  isNull?: string[];
  notNull?: string[];
}

interface RedactSource {
  title: string;
  body: string;
  original_title: string | null;
  original_body: string | null;
}

interface AnswerColumns {
  answered_at: string;
  updated_at: string;
  author_id: string | null;
  title: string;
}

// 목록은 본문, 답변, 원문, 메모를 읽지 않는다(검토 14 N7).
const LIST_COLUMNS =
  "id, number, kind, title, author_name, status, is_secret, hidden_at, deleted_at, redacted_at, answered_at, org_name, org_type, contact_name, expected_users, assignee_id, created_at";

// 엑셀 행은 본문과 답변까지 읽되 가리기 전 원문과 관리자 메모는 읽지 않는다(계획 7 N10, 검토 15 N1).
const EXPORT_COLUMNS = `${LIST_COLUMNS}, body, answer_body, author_org`;

const DETAIL_COLUMNS = `${EXPORT_COLUMNS}, answered_by, admin_memo, original_title, original_body, updated_at`;

const ATTACHMENT_COLUMNS =
  "id, original_name, mime, byte_size, detached_at, created_at";

// Supabase 는 한 번에 1000행까지만 주므로 이 크기로 나눠 끝까지 읽는다.
const EXPORT_CHUNK = SUPABASE_PAGE_ROWS;

/** 도입 문의 칸. 도입이 아니면 null(DB check 가 도입일 때만 채운다). */
function introOf(row: PostColumns): QnaIntro | null {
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

const STALE_MESSAGE =
  "다른 관리자가 먼저 고쳤어요. 새로 불러온 뒤 다시 시도해 주세요.";

/**
 * DB 오류를 응답으로 바꾼다. check 위반(23514)은 400 VALIDATION_FAILED, 나머지는 코드만 담아 던진다.
 * 오류 객체의 message, details 에는 글 내용이 실릴 수 있어 그대로 던지지 않는다(검토 15 N7).
 */
function dbFailure(error: { code?: string }): never {
  if (error.code === "23514") {
    throw new ProblemError(
      400,
      VALIDATION_FAILED_MESSAGE,
      PROBLEM_CODE.VALIDATION_FAILED,
    );
  }
  throw new Error(`qna db ${error.code}`);
}

function actorId(userId: string | undefined): string {
  if (!userId) throw new Error("qna actor missing");
  return userId;
}

/** 상태 변경과 담당자 지정은 도입 문의만이다. */
async function requireIntro(db: SupabaseClient, id: string): Promise<void> {
  if ((await readKind(db, id)) !== "intro") {
    throw new ProblemError(
      400,
      "도입 문의만 바꿀 수 있어요.",
      QNA_ADMIN_ERROR.INTRO_ONLY,
    );
  }
}

/** 활성 본사 관리자인가. 담당자 후보 목록(/assignees)과 같은 규칙이다. */
async function isActiveHqAdmin(
  db: SupabaseClient,
  profileId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from("admin_member_directory")
    .select("profile_id")
    .eq("profile_id", profileId)
    .eq("status", "active")
    .maybeSingle();
  if (error) dbFailure(error);
  return data !== null;
}

/** 글의 유형. 없으면 404. */
async function readKind(db: SupabaseClient, id: string) {
  const { data, error } = await db
    .from("qna_posts")
    .select("kind")
    .eq("id", id)
    .maybeSingle();
  if (error) dbFailure(error);
  if (!data) throw notFound("문의");
  return (data as { kind: PostColumns["kind"] }).kind;
}

/**
 * 글 한 줄을 수정한다. where id, updated_at(화면이 받은 값), guard 열 조건이고, 고친 줄의 columns 를 돌려준다.
 * 0행이면 다시 읽어 없는 글은 404, 있으면(다른 관리자가 먼저 고쳤거나 이미 답변, 숨김 등 조건 불일치) 409 STALE 이다.
 */
async function saveGuarded<Saved>(
  db: SupabaseClient,
  id: string,
  updatedAt: string,
  patch: Record<string, unknown>,
  columns: string,
  guard: SaveGuard = {},
): Promise<Saved> {
  let query = db
    .from("qna_posts")
    .update(patch)
    .eq("id", id)
    .eq("updated_at", updatedAt);
  for (const column of guard.isNull ?? []) query = query.is(column, null);
  for (const column of guard.notNull ?? []) {
    query = query.not(column, "is", null);
  }
  const { data, error } = await query.select(columns).maybeSingle();
  if (error) dbFailure(error);
  if (data) return data as Saved;
  return noRowsFailure(db, id);
}

/** 0행일 때: 없는 글은 404, 있으면 409 STALE. */
async function noRowsFailure(db: SupabaseClient, id: string): Promise<never> {
  const reread = await db
    .from("qna_posts")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (reread.error) dbFailure(reread.error);
  if (!reread.data) throw notFound("문의");
  throw new ProblemError(409, STALE_MESSAGE, QNA_ADMIN_ERROR.STALE);
}

const writeGuard = admin({
  permission: { key: "qnaPosts" },
  unhandledMessage: "온라인문의를 저장하지 못했습니다.",
  logLabel: "[admin/qna/posts/id/action]",
});
const listGuard = admin({
  permission: { key: "qnaPosts" },
  unhandledMessage: "온라인문의 목록을 불러오지 못했습니다.",
  logLabel: "[admin/qna/posts]",
});
// 관리자 id 들의 이름을 한 번에 읽는다(담당자, 답변자. 글마다 읽지 않는다). 담당자 후보(/assignees)와 같은 admin_member_directory 가 원본이다.
async function adminNames(
  db: SupabaseClient,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await db
    .from("admin_member_directory")
    .select("profile_id, member_name")
    .in("profile_id", [...new Set(ids)]);
  if (error) dbFailure(error);
  return new Map(
    ((data ?? []) as DirectoryColumns[]).flatMap((row) =>
      row.member_name ? [[row.profile_id, row.member_name] as const] : [],
    ),
  );
}

/**
 * 새 문의 알림 받는 직원. app_settings 한 키의 id 목록 중 지금도 본사 관리자(담당자 후보와 같은 규칙)인 직원만 이름과 함께 준다.
 * 저장된 값이 배열이 아니면 빈 목록이다. updatedAt 은 DB 문자열 그대로(낙관적 잠금 토큰)이고 저장한 적이 없으면 null 이다.
 */
async function readAlertRecipients(
  db: SupabaseClient,
): Promise<AdminQnaAlertRecipients> {
  const { data, error } = await db
    .from("app_settings")
    .select("value, updated_at")
    .eq("key", CONSULT_ALERT_RECIPIENTS_KEY)
    .maybeSingle();
  if (error) dbFailure(error);
  const row = data as { value: unknown; updated_at: string } | null;
  if (!row) return { items: [], updatedAt: null };
  const ids = Array.isArray(row.value)
    ? row.value.filter((id): id is string => typeof id === "string")
    : [];
  if (ids.length === 0) return { items: [], updatedAt: row.updated_at };
  const directory = await db
    .from("admin_member_directory")
    .select("profile_id, member_name")
    .in("profile_id", ids)
    .eq("status", "active");
  if (directory.error) dbFailure(directory.error);
  const names = new Map(
    ((directory.data ?? []) as DirectoryColumns[]).flatMap((entry) =>
      entry.member_name ? [[entry.profile_id, entry.member_name] as const] : [],
    ),
  );
  return {
    items: ids.flatMap((id) => {
      const name = names.get(id);
      return name ? [{ id, name }] : [];
    }),
    updatedAt: row.updated_at,
  };
}

const alertRecipientsWriteGuard = admin({
  permission: { key: "qnaPosts" },
  unhandledMessage: "새 문의 알림 받는 직원을 저장하지 못했습니다.",
  logLabel: "[admin/qna/alert-recipients]",
});

/** 처음 저장. 그 사이 다른 관리자가 먼저 저장했으면(키 중복 23505) 409 STALE 이다. */
async function insertAlertRecipients(db: SupabaseClient, ids: string[]) {
  const { error } = await db
    .from("app_settings")
    .insert({ key: CONSULT_ALERT_RECIPIENTS_KEY, value: ids })
    .select("updated_at")
    .single();
  if (error?.code === "23505") {
    throw new ProblemError(409, STALE_MESSAGE, QNA_ADMIN_ERROR.STALE);
  }
  if (error) dbFailure(error);
}

/** 고른 직원이 모두 활성 본사 관리자(담당자 후보와 같은 규칙)인가. 하나라도 아니면 400. */
async function requireAdminCandidates(
  db: SupabaseClient,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const { data, error } = await db
    .from("admin_member_directory")
    .select("profile_id")
    .in("profile_id", ids)
    .eq("status", "active");
  if (error) dbFailure(error);
  if (((data ?? []) as { profile_id: string }[]).length !== ids.length) {
    throw new ProblemError(
      400,
      "알림은 본사 관리자만 받을 수 있어요.",
      QNA_ADMIN_ERROR.ALERT_RECIPIENT_INVALID,
    );
  }
}

/** 갱신. 화면이 받은 updated_at 과 같을 때만 쓰고, 0행이면 다른 관리자가 먼저 고친 것이라 409 STALE 이다. */
async function updateAlertRecipients(
  db: SupabaseClient,
  ids: string[],
  updatedAt: string,
) {
  const { data, error } = await db
    .from("app_settings")
    .update({ value: ids, updated_at: new Date().toISOString() })
    .eq("key", CONSULT_ALERT_RECIPIENTS_KEY)
    .eq("updated_at", updatedAt)
    .select("updated_at")
    .maybeSingle();
  if (error) dbFailure(error);
  if (!data) {
    throw new ProblemError(409, STALE_MESSAGE, QNA_ADMIN_ERROR.STALE);
  }
}

const exportGuard = admin({
  permission: { key: "qnaPosts", level: "download" },
  unhandledMessage: "온라인문의 내려받기 자료를 불러오지 못했습니다.",
  logLabel: "[admin/qna/export]",
});
const detailGuard = admin({
  permission: { key: "qnaPosts" },
  unhandledMessage: "온라인문의를 불러오지 못했습니다.",
  logLabel: "[admin/qna/posts/id]",
});
const attachmentGuard = admin({
  permission: { key: "qnaPosts" },
  unhandledMessage: "첨부 주소를 만들지 못했습니다.",
  logLabel: "[admin/qna/posts/id/attachments]",
});
const alertRecipientsGuard = admin({
  permission: { key: "qnaPosts" },
  unhandledMessage: "새 문의 알림 받는 직원을 처리하지 못했습니다.",
  logLabel: "[admin/qna/alert-recipients]",
});
const assigneesGuard = admin({
  permission: { key: "qnaPosts" },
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
    if (error) dbFailure(error);
    const items = ((data ?? []) as DirectoryColumns[]).flatMap((row) =>
      row.member_name ? [{ id: row.profile_id, name: row.member_name }] : [],
    );
    return c.json({ items } satisfies AdminQnaAssignees);
  })
  .all("/assignees", methodNotAllowed("GET"))
  .get("/alert-recipients", alertRecipientsGuard, async (c) =>
    c.json(
      (await readAlertRecipients(
        c.var.supabaseAdmin,
      )) satisfies AdminQnaAlertRecipients,
    ),
  )
  .put(
    "/alert-recipients",
    alertRecipientsWriteGuard,
    validate("json", adminAlertRecipientsBody),
    async (c) => {
      const { updatedAt, ids } = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      await requireAdminCandidates(db, ids);
      if (updatedAt === null) await insertAlertRecipients(db, ids);
      else await updateAlertRecipients(db, ids, updatedAt);
      return c.json(
        (await readAlertRecipients(db)) satisfies AdminQnaAlertRecipients,
      );
    },
  )
  .all("/alert-recipients", methodNotAllowed("GET", "PUT"))
  .get(
    "/export",
    exportGuard,
    validate("query", adminExportQuery),
    async (c) => {
      const { kind, status } = c.req.valid("query");
      const db = c.var.supabaseAdmin;
      const rows: ExportColumns[] = [];
      for (let from = 0; ; from += EXPORT_CHUNK) {
        let query = db.from("qna_posts").select(EXPORT_COLUMNS);
        if (kind) query = query.eq("kind", kind);
        if (status) query = query.eq("status", status);
        const { data, error } = await query
          .order("created_at", { ascending: false })
          .order("number", { ascending: false })
          .range(from, from + EXPORT_CHUNK - 1);
        if (error) dbFailure(error);
        const chunk = (data ?? []) as ExportColumns[];
        rows.push(...chunk);
        if (chunk.length < EXPORT_CHUNK) break;
      }

      const names = await adminNames(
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
    const read = async (from: number, to: number) => {
      let query = db.from("qna_posts").select(LIST_COLUMNS, { count: "exact" });
      if (kind) query = query.eq("kind", kind);
      if (status) query = query.eq("status", status);
      const result = await query
        .order("created_at", { ascending: false })
        .order("number", { ascending: false })
        .range(from, to);
      // 범위 오류는 readPage 가 건수를 다시 읽는다.
      if (result.error && result.error.code !== "PGRST103")
        dbFailure(result.error);
      return result;
    };
    const { items: rows, total } = await readPage<PostColumns>(
      read,
      page,
      QNA_PAGE_SIZE,
      "qna posts",
    );

    const names = await adminNames(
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
      total,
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
      if (error) dbFailure(error);
      const row = data as DetailColumns | null;
      if (!row) throw notFound("문의");

      const [files, names] = await Promise.all([
        db
          .from("qna_attachments")
          .select(ATTACHMENT_COLUMNS)
          .eq("post_id", id)
          .order("created_at"),
        adminNames(db, row.answered_by ? [row.answered_by] : []),
      ]);
      if (files.error) dbFailure(files.error);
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
        attachments: ((files.data ?? []) as AttachmentColumns[]).map(
          (file) => ({
            id: file.id,
            originalName: file.original_name,
            mime: file.mime,
            byteSize: file.byte_size,
            detached: file.detached_at !== null,
            createdAt: new Date(file.created_at).toISOString(),
          }),
        ),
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
      if (error) dbFailure(error);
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
  .all("/posts/:id/attachments/:attId", methodNotAllowed("GET"))
  .post(
    "/posts/:id/answer",
    writeGuard,
    validate("param", postIdParams),
    validate("json", adminAnswerBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { updatedAt, body } = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      const kind = await readKind(db, id);
      // 첫 답변만: answered_at, deleted_at 이 비어 있을 때만 쓴다(답변 수정은 두지 않는다).
      const row = await saveGuarded<AnswerColumns>(
        db,
        id,
        updatedAt,
        {
          answer_body: body,
          answered_at: new Date().toISOString(),
          answered_by: actorId(c.var.userId),
          ...(kind === "intro" ? {} : { status: "answered" }),
        },
        "answered_at, updated_at, author_id, title",
        { isNull: ["answered_at", "deleted_at"] },
      );
      // 행이 돌아온 요청만 알린다. 답변은 이미 저장됐으니 알림이 던져도 실패로 알리기만 한다.
      let notice: QnaAnswerNotice;
      try {
        notice = await notifyQnaAnswered(db, {
          postId: id,
          authorId: row.author_id,
          title: row.title,
          answeredAt: new Date(row.answered_at).toISOString(),
        });
      } catch {
        notice = "failed";
      }
      return c.json({
        updatedAt: row.updated_at,
        notice,
      } satisfies AdminQnaAnswerSaved);
    },
  )
  .all("/posts/:id/answer", methodNotAllowed("POST"))
  .patch(
    "/posts/:id/status",
    writeGuard,
    validate("param", postIdParams),
    validate("json", adminStatusBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { updatedAt, status } = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      await requireIntro(db, id);
      const row = await saveGuarded<{ updated_at: string }>(
        db,
        id,
        updatedAt,
        { status },
        "updated_at",
      );
      return c.json({ updatedAt: row.updated_at } satisfies AdminQnaSaved);
    },
  )
  .all("/posts/:id/status", methodNotAllowed("PATCH"))
  .patch(
    "/posts/:id/memo",
    writeGuard,
    validate("param", postIdParams),
    validate("json", adminMemoBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { updatedAt, memo } = c.req.valid("json");
      const row = await saveGuarded<{ updated_at: string }>(
        c.var.supabaseAdmin,
        id,
        updatedAt,
        { admin_memo: memo },
        "updated_at",
      );
      return c.json({ updatedAt: row.updated_at } satisfies AdminQnaSaved);
    },
  )
  .all("/posts/:id/memo", methodNotAllowed("PATCH"))
  .patch(
    "/posts/:id/assignee",
    writeGuard,
    validate("param", postIdParams),
    validate("json", adminAssigneeBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { updatedAt, assigneeId } = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      await requireIntro(db, id);
      if (assigneeId !== null && !(await isActiveHqAdmin(db, assigneeId))) {
        throw new ProblemError(
          400,
          "담당자는 본사 관리자만 지정할 수 있어요.",
          QNA_ADMIN_ERROR.ASSIGNEE_INVALID,
        );
      }
      const row = await saveGuarded<{ updated_at: string }>(
        db,
        id,
        updatedAt,
        { assignee_id: assigneeId },
        "updated_at",
      );
      return c.json({ updatedAt: row.updated_at } satisfies AdminQnaSaved);
    },
  )
  .all("/posts/:id/assignee", methodNotAllowed("PATCH"))
  .post(
    "/posts/:id/hide",
    writeGuard,
    validate("param", postIdParams),
    validate("json", adminVersionBody),
    async (c) => {
      const { id } = c.req.valid("param");
      // hidden_at 이 비어 있을 때만 쓰므로 처음 숨긴 사람과 시각이 남는다.
      const row = await saveGuarded<{ updated_at: string }>(
        c.var.supabaseAdmin,
        id,
        c.req.valid("json").updatedAt,
        {
          hidden_at: new Date().toISOString(),
          hidden_by: actorId(c.var.userId),
        },
        "updated_at",
        { isNull: ["hidden_at"] },
      );
      return c.json({ updatedAt: row.updated_at } satisfies AdminQnaSaved);
    },
  )
  .all("/posts/:id/hide", methodNotAllowed("POST"))
  .post(
    "/posts/:id/unhide",
    writeGuard,
    validate("param", postIdParams),
    validate("json", adminVersionBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const row = await saveGuarded<{ updated_at: string }>(
        c.var.supabaseAdmin,
        id,
        c.req.valid("json").updatedAt,
        { hidden_at: null, hidden_by: null },
        "updated_at",
        { notNull: ["hidden_at"] },
      );
      return c.json({ updatedAt: row.updated_at } satisfies AdminQnaSaved);
    },
  )
  .all("/posts/:id/unhide", methodNotAllowed("POST"))
  .post(
    "/posts/:id/redact",
    writeGuard,
    validate("param", postIdParams),
    validate("json", adminRedactBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { updatedAt, title, body } = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      // supabase-js 의 update 는 다른 칸의 coalesce 를 쓸 수 없다. 같은 updated_at 으로 현재 값을 읽고,
      // 처음 원문(original_*)이 비어 있을 때만 현재 제목, 본문을 담아 쓴다. 쓰기도 같은 updated_at 조건이라
      // 그 사이 다른 관리자가 고치면 0행이 되어 409 이고, 처음 원문은 덮이지 않는다.
      const { data, error } = await db
        .from("qna_posts")
        .select("title, body, original_title, original_body")
        .eq("id", id)
        .eq("updated_at", updatedAt)
        .maybeSingle();
      if (error) dbFailure(error);
      const current = data as RedactSource | null;
      if (!current) return noRowsFailure(db, id);
      const row = await saveGuarded<{ updated_at: string }>(
        db,
        id,
        updatedAt,
        {
          original_title: current.original_title ?? current.title,
          original_body: current.original_body ?? current.body,
          title,
          body,
          redacted_at: new Date().toISOString(),
          redacted_by: actorId(c.var.userId),
        },
        "updated_at",
      );
      return c.json({ updatedAt: row.updated_at } satisfies AdminQnaSaved);
    },
  )
  .all("/posts/:id/redact", methodNotAllowed("POST"));
