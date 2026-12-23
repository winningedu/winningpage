// GET /api/cron/qna-cleanup, 온라인문의 첨부와 글 보관 기간 정리 (매일 20:10 UTC)
//
// (1) 글에 붙지 않은 채 24시간이 지난 대기 첨부(버린 것 포함)의 파일과 행을 지운다.
// (2) 작성 3년이 지난 글의 첨부 파일과 행을 지우고, 첨부가 하나도 안 남은 글을 지운다.
//     글의 created_at 이 기준이다(나중에 붙은 첨부, 뺀 첨부도 같은 날 함께 지운다). 삭제, 비공개, 가리기 글도 포함한다.
// 파일 삭제가 실패한 묶음은 행을 남겨 다음 날 다시 집는다. 묶음마다 행을 바로 지워 시간 초과에도 진행분이 남는다.
// 글과 첨부의 FK 는 on delete no action 이라 첨부가 남은 글은 지우지 않는다.
//
// 응답: 200 { cutoff, pending: { deleted, blocked }, expired: { attachmentsDeleted, postsDeleted, blocked } },
// 실패는 problem(401 UNAUTHORIZED, 405, 500).

import { QNA_BUCKET } from "@winning/shared/qna/uploads.js";
import { SUPABASE_PAGE_ROWS } from "#api/_lib/db/pageRows.js";
import { cronApp, cronRoute } from "#api/_lib/hono/cron.js";
import type { createSupabaseAdmin } from "#api/_lib/supabaseAdmin.js";

type Admin = ReturnType<typeof createSupabaseAdmin>;

interface AttachmentRef {
  id: string;
  path: string;
}

interface PageRead<T> {
  data: T[] | null;
  error: { code?: string } | null;
}

export const config = { runtime: "nodejs" };

const RETENTION_YEARS = 3;
const PENDING_HOURS = 24;
const CHUNK = 100;
// PostgREST 한 응답의 최대 행 수(max-rows 기본값). 이보다 많으면 쪽으로 나눠 끝까지 읽는다.
const PAGE = SUPABASE_PAGE_ROWS;

const guard = cronRoute({
  authFailureMessage: "Unauthorized",
  unhandledMessage: "온라인문의 정리 중 오류가 발생했습니다.",
  logLabel: "cron/qna-cleanup",
});

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK)
    out.push(items.slice(i, i + CHUNK));
  return out;
}

// 읽기를 쪽(PAGE행)으로 끝까지 읽는다. 읽는 동안에는 지우지 않으므로 쪽 경계가 밀리지 않는다(호출한 쪽이 읽기를 마친 뒤 지운다).
async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<PageRead<T>>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) fail(error);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return out;
  }
}

// 원본 오류 객체에는 행 내용이 실릴 수 있어 코드만 남긴다.
function fail(error: { code?: string }): never {
  throw new Error(`qna db ${error.code ?? "unknown"}`);
}

// 파일을 지우고 성공한 묶음의 행을 바로 지운다. 지운 행 수를 돌려준다.
async function removeAttachments(admin: Admin, rows: AttachmentRef[]) {
  let deleted = 0;
  for (const part of chunks(rows)) {
    const { error: removeError } = await admin.storage
      .from(QNA_BUCKET)
      .remove(part.map((r) => r.path));
    if (removeError) continue;
    const { error } = await admin
      .from("qna_attachments")
      .delete()
      .in(
        "id",
        part.map((r) => r.id),
      );
    if (error) fail(error);
    deleted += part.length;
  }
  return deleted;
}

async function sweepPending(admin: Admin, before: string) {
  const rows = await readAll<AttachmentRef>((from, to) =>
    admin
      .from("qna_attachments")
      .select("id, path")
      .is("post_id", null)
      .lt("created_at", before)
      .order("id")
      .range(from, to),
  );
  const deleted = await removeAttachments(admin, rows);

  const left = await admin
    .from("qna_attachments")
    .select("id", { count: "exact", head: true })
    .is("post_id", null)
    .lt("created_at", before);
  if (left.error) fail(left.error);
  return { deleted, blocked: left.count ?? 0 };
}

async function sweepExpired(admin: Admin, cutoff: string) {
  const posts = await readAll<{ id: string }>((from, to) =>
    admin
      .from("qna_posts")
      .select("id")
      .lt("created_at", cutoff)
      .order("id")
      .range(from, to),
  );
  const postIds = posts.map((p) => p.id);

  let attachmentsDeleted = 0;
  for (const part of chunks(postIds)) {
    const rows = await readAll<AttachmentRef>((from, to) =>
      admin
        .from("qna_attachments")
        .select("id, path")
        .in("post_id", part)
        .order("id")
        .range(from, to),
    );
    attachmentsDeleted += await removeAttachments(admin, rows);
  }

  // 첨부가 남은 글은 지우지 않는다. 다시 읽어 남은 첨부를 센다.
  let blocked = 0;
  let postsDeleted = 0;
  for (const part of chunks(postIds)) {
    const left = await readAll<{ id: string; post_id: string | null }>(
      (from, to) =>
        admin
          .from("qna_attachments")
          .select("id, post_id")
          .in("post_id", part)
          .order("id")
          .range(from, to),
    );
    blocked += left.length;
    const held = new Set(left.map((r) => r.post_id as string));
    const free = part.filter((id) => !held.has(id));
    if (free.length === 0) continue;
    const del = await admin.from("qna_posts").delete().in("id", free);
    if (del.error) fail(del.error);
    postsDeleted += free.length;
  }
  return { attachmentsDeleted, postsDeleted, blocked };
}

const app = cronApp("/api/cron/qna-cleanup", guard, async (c) => {
  const now = new Date();
  const pendingBefore = new Date(
    now.getTime() - PENDING_HOURS * 3600_000,
  ).toISOString();
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() - RETENTION_YEARS);
  const cutoff = d.toISOString();

  const pending = await sweepPending(c.var.supabaseAdmin, pendingBefore);
  const expired = await sweepExpired(c.var.supabaseAdmin, cutoff);

  console.log(
    `cron/qna-cleanup cutoff=${cutoff} 대기 삭제 ${pending.deleted} 남음 ${pending.blocked}, 만료 첨부 ${expired.attachmentsDeleted} 글 ${expired.postsDeleted} 남음 ${expired.blocked}`,
  );

  return c.json({ cutoff, pending, expired });
});

export default { fetch: app.fetch };
