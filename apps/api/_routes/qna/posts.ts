// /api/qna/posts. 계약은 packages/shared/qna/posts.ts, 보기 규칙은 apps/api/_lib/qna/visibility.ts.
// GET 목록, 상세는 로그인 없이 읽는다(Bearer 토큰이 있으면 본인 글을 알아본다). 모든 qna GET 은 no-store 다(비밀글 응답이 캐시에 남지 않게).

import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  type authorPreviewSchema,
  createPostBody,
  listQuery,
  type postDetailSchema,
  postIdParams,
  type postListSchema,
  type postSavedSchema,
  QNA_DB_ERROR,
  QNA_ERROR,
  QNA_PAGE_SIZE,
  updatePostBody,
} from "@winning/shared/qna/posts.js";
import type { z } from "zod";
import { notifyConsultReceived } from "#api/_lib/consult/notify.js";
import { readPage } from "#api/_lib/db/readPage.js";
import { baseFactory } from "#api/_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { resolveUser } from "#api/_lib/httpAuth.js";
import {
  AUTH_REQUIRED_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
} from "#api/_lib/httpResponse.js";
import { escapeIlikeForOr } from "#api/_lib/ilike.js";
import { attachUploads } from "#api/_lib/qna/attachments.js";
import { qnaDbError } from "#api/_lib/qna/dbError.js";
import { readViewablePost } from "#api/_lib/qna/readPost.js";
import { assertQnaBoardOpen } from "#api/_lib/qna/switch.js";
import type { QnaAttachment, QnaPost } from "#api/_lib/qna/types.js";
import {
  QNA_POST_COLUMNS,
  toDetail,
  toListItem,
} from "#api/_lib/qna/visibility.js";

interface AuthorProfile {
  name: string | null;
  tenant_id: string | null;
  school_name: string | null;
}

interface EditState {
  kind: string;
  author_id: string | null;
  deleted_at: string | null;
  answered_at: string | null;
  status: string;
  redacted_at: string | null;
}

/** PostgREST: 요청한 범위가 결과 끝을 넘었다. */
const OUT_OF_RANGE = "PGRST103";

const NO_STORE = { "Cache-Control": "no-store" };

const SAVE_MESSAGE: Record<keyof typeof QNA_DB_ERROR, string> = {
  WC111: "문의를 너무 자주 올렸어요. 잠시 뒤 다시 시도해 주세요.",
  WC112: "첨부를 확인하지 못했어요. 다시 올려 주세요.",
  WC113: "첨부는 글당 5개, 합계 30MB까지 올릴 수 있어요.",
};

function isSaveCode(
  code: string | undefined,
): code is keyof typeof QNA_DB_ERROR {
  return code !== undefined && code in QNA_DB_ERROR;
}

/** 저장 함수의 SQLSTATE 를 응답으로. 모르는 오류는 코드만 담아 던진다(details 에 글 내용이 실릴 수 있다). */
function saveProblem(error: { code?: string }): Error {
  if (isSaveCode(error.code)) {
    const known = QNA_DB_ERROR[error.code];
    return new ProblemError(known.status, SAVE_MESSAGE[error.code], known.code);
  }
  if (error.code === "23514") {
    return new ProblemError(
      400,
      VALIDATION_FAILED_MESSAGE,
      PROBLEM_CODE.VALIDATION_FAILED,
    );
  }
  return qnaDbError(error);
}

/** 작성 시점 이름과 소속 사본. 이름이 없으면 채우지 않고 거절한다. 소속은 기관 이름(기본 소속은 제외), 없으면 학교 이름. */
async function readAuthor(db: SupabaseClient, uid: string) {
  const { data, error } = await db
    .from("profiles")
    .select("name, tenant_id, school_name")
    .eq("id", uid)
    .maybeSingle();
  if (error) throw qnaDbError(error);
  const profile = data as AuthorProfile | null;
  const name = profile?.name?.trim();
  if (!name) {
    throw new ProblemError(
      400,
      "내 정보에 이름이 없어요. 이름을 입력한 뒤 다시 시도해 주세요.",
      QNA_ERROR.PROFILE_NAME_MISSING,
    );
  }
  let org: string | null = null;
  if (profile?.tenant_id) {
    const { data: tenant, error: tenantError } = await db
      .from("tenants")
      .select("name, is_catch_all")
      .eq("id", profile.tenant_id)
      .maybeSingle();
    if (tenantError) throw qnaDbError(tenantError);
    if (tenant && !tenant.is_catch_all) org = tenant.name;
  }
  return { name, org: org ?? (profile?.school_name?.trim() || null) };
}

const EDITABLE_STATUS = ["waiting", "received"];

async function readEditState(db: SupabaseClient, id: string) {
  const { data, error } = await db
    .from("qna_posts")
    .select("kind, author_id, deleted_at, answered_at, status, redacted_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw qnaDbError(error);
  return data as EditState | null;
}

const lockedProblem = () =>
  new ProblemError(
    409,
    "답변이 등록된 글은 수정하거나 삭제할 수 없어요",
    QNA_ERROR.POST_LOCKED,
  );

/**
 * 고치거나 지울 수 없는 글의 응답(리뷰 14 N2). 순서: 없는 글, 남의 글, 삭제 글은 404, 답변됐거나 상태가 waiting, received 가 아니면 409 POST_LOCKED,
 * 가려진 글은 409 POST_REDACTED(삭제는 가려진 글도 된다). 고칠 수 있으면 null.
 */
function blockedProblem(
  state: EditState | null,
  uid: string,
  forDelete: boolean,
): Error | null {
  if (!state || state.author_id !== uid || state.deleted_at !== null) {
    return notFound("글");
  }
  if (state.answered_at !== null || !EDITABLE_STATUS.includes(state.status)) {
    return lockedProblem();
  }
  if (!forDelete && state.redacted_at !== null) {
    return new ProblemError(
      409,
      "관리자가 개인정보를 가린 글은 수정할 수 없어요",
      QNA_ERROR.POST_REDACTED,
    );
  }
  return null;
}

const memberGuard = user({
  unhandledMessage: "문의 글을 저장하지 못했어요.",
  logLabel: "qna/posts",
  headers: NO_STORE,
});

const readGuard = publicRoute({
  unhandledMessage: "문의 글을 불러오지 못했어요.",
  logLabel: "qna/posts",
  headers: NO_STORE,
});

export const posts = baseFactory
  .createApp()
  .get("/author", memberGuard, async (c) => {
    const author = await readAuthor(c.var.supabaseAdmin, c.var.user.id);
    return c.json(author satisfies z.output<typeof authorPreviewSchema>);
  })
  .all("/author", methodNotAllowed("GET"))
  .get("/", readGuard, validate("query", listQuery), async (c) => {
    const { page, kind, q, mine } = c.req.valid("query");
    const authed = await resolveUser({ headers: nodeHeaders(c) });
    const uid = authed?.userId ?? null;
    if (mine && !uid) {
      throw new ProblemError(
        401,
        AUTH_REQUIRED_MESSAGE,
        PROBLEM_CODE.UNAUTHENTICATED,
      );
    }

    const read = async (from: number, to: number) => {
      let query = c.var
        .supabaseAdmin()
        .from("qna_posts")
        .select(QNA_POST_COLUMNS, { count: "exact" })
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);
      if (kind) query = query.eq("kind", kind);
      if (mine && uid) query = query.eq("author_id", uid);
      // 미게시 글은 본인에게만(결정 34). 개수와 쪽이 맞도록 서버에서 거른다. or() 에는 고정된 열 조건과 회원 id(uuid)만 넣는다.
      query = uid
        ? query.or(`hidden_at.is.null,author_id.eq.${uid}`)
        : query.is("hidden_at", null);
      // 비밀글도 제목 검색에 포함한다(결정 33).
      if (q) query = query.ilike("title", `%${escapeIlikeForOr(q)}%`);
      const result = await query;
      // 오류는 코드만 남긴다. 범위 오류는 readPage 가 건수를 다시 읽는다.
      if (result.error && result.error.code !== OUT_OF_RANGE)
        throw qnaDbError(result.error);
      return result;
    };
    const { items, total } = await readPage<QnaPost>(
      read,
      page,
      QNA_PAGE_SIZE,
      "qna posts",
    );

    return c.json({
      items: items.map((row) => toListItem(row, uid)),
      total,
      page,
      pageSize: QNA_PAGE_SIZE,
    } satisfies z.output<typeof postListSchema>);
  })
  .post("/", memberGuard, validate("json", createPostBody), async (c) => {
    const body = c.req.valid("json");
    const db = c.var.supabaseAdmin;
    const uid = c.var.user.id;
    await assertQnaBoardOpen(db);
    const author = await readAuthor(db, uid);
    await attachUploads(db, uid, body.attachmentIds);

    const { data, error } = await db.rpc("fn_qna_create_post", {
      p_author_id: uid,
      p_author_name: author.name,
      p_author_org: author.org,
      p_kind: body.kind,
      p_title: body.title,
      p_body: body.body,
      p_is_secret: body.isSecret,
      p_org_name: body.intro?.orgName ?? null,
      p_org_type: body.intro?.orgType ?? null,
      p_contact_name: body.intro?.contactName ?? null,
      p_expected_users: body.intro?.expectedUsers ?? null,
      p_attachment_ids: body.attachmentIds,
    });
    if (error) throw saveProblem(error);
    const post = data as { id: string; created_at: string };

    // 알림은 저장 뒤에 보내고, 실패해도 응답은 성공이다. notify 함수는 던지지 않지만 응답이 알림에 묶이지 않게 한 번 더 막는다.
    if (body.kind === "intro" && body.intro) {
      try {
        await notifyConsultReceived(db, {
          route: "qnaIntro",
          table: "qna_posts",
          rowId: post.id,
          applicantName: body.intro.contactName,
          receivedAt: new Date(post.created_at).toISOString(),
          authorId: uid,
        });
      } catch {
        console.error(`qna/posts intro notify failed post=${post.id}`);
      }
    }
    return c.json(
      { id: post.id } satisfies z.output<typeof postSavedSchema>,
      201,
    );
  })
  .all("/", methodNotAllowed("GET", "POST"))
  .get("/:id", readGuard, validate("param", postIdParams), async (c) => {
    const { id } = c.req.valid("param");
    const authed = await resolveUser({ headers: nodeHeaders(c) });
    const uid = authed?.userId ?? null;
    const db = c.var.supabaseAdmin();
    const row = await readViewablePost(db, id, uid);
    if (!row) throw notFound("글");

    // 비회원에게는 첨부 키를 싣지 않는다(결정 7).
    let attachments: QnaAttachment[] | undefined;
    if (uid) {
      const { data, error } = await db
        .from("qna_attachments")
        .select("id, original_name, mime, byte_size")
        .eq("post_id", row.id)
        .is("detached_at", null)
        .order("created_at", { ascending: true });
      if (error) throw qnaDbError(error);
      attachments = (data as QnaAttachment[] | null) ?? [];
    }
    return c.json(
      toDetail(row, uid, attachments) satisfies z.output<
        typeof postDetailSchema
      >,
    );
  })
  .patch(
    "/:id",
    memberGuard,
    validate("param", postIdParams),
    validate("json", updatePostBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      const db = c.var.supabaseAdmin;
      const uid = c.var.user.id;
      await assertQnaBoardOpen(db);

      const state = await readEditState(db, id);
      const blocked = blockedProblem(state, uid, false);
      if (blocked) throw blocked;
      if ((state?.kind === "intro") !== (body.intro !== null)) {
        throw new ProblemError(
          400,
          VALIDATION_FAILED_MESSAGE,
          PROBLEM_CODE.VALIDATION_FAILED,
          {
            errors: [
              { path: "intro", message: "도입 문의만 기관 정보를 받아요" },
            ],
          },
        );
      }

      // 이미 이 글에 붙은 첨부는 검사하지 않고 새로 붙일 것만 검사한다.
      const { data: attached, error: attachedError } = await db
        .from("qna_attachments")
        .select("id")
        .eq("post_id", id)
        .is("detached_at", null);
      if (attachedError) throw qnaDbError(attachedError);
      const kept = new Set(
        ((attached as { id: string }[] | null) ?? []).map((a) => a.id),
      );
      await attachUploads(
        db,
        uid,
        body.attachmentIds.filter((attachmentId) => !kept.has(attachmentId)),
      );

      const { error } = await db.rpc("fn_qna_update_post", {
        p_post_id: id,
        p_author_id: uid,
        p_title: body.title,
        p_body: body.body,
        p_is_secret: body.isSecret,
        p_org_name: body.intro?.orgName ?? null,
        p_org_type: body.intro?.orgType ?? null,
        p_contact_name: body.intro?.contactName ?? null,
        p_expected_users: body.intro?.expectedUsers ?? null,
        p_attachment_ids: body.attachmentIds,
      });
      if (error?.code === "WC114") {
        // 읽은 뒤에 답변이 달렸거나 가려진 경우. 다시 읽어 같은 순서로 가른다.
        throw (
          blockedProblem(await readEditState(db, id), uid, false) ??
          lockedProblem()
        );
      }
      if (error) throw saveProblem(error);
      return c.json({ id } satisfies z.output<typeof postSavedSchema>);
    },
  )
  .delete("/:id", memberGuard, validate("param", postIdParams), async (c) => {
    const { id } = c.req.valid("param");
    const db = c.var.supabaseAdmin;
    const uid = c.var.user.id;
    // 스위치와 상관없이 지울 수 있다. 조건을 건 갱신 한 번이라 답변과 겹쳐도 어긋나지 않는다.
    const { data, error } = await db
      .from("qna_posts")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id)
      .eq("author_id", uid)
      .is("answered_at", null)
      .is("deleted_at", null)
      .in("status", EDITABLE_STATUS)
      .select("id");
    if (error) throw qnaDbError(error);
    if (((data as unknown[] | null) ?? []).length === 0) {
      throw (
        blockedProblem(await readEditState(db, id), uid, true) ??
        lockedProblem()
      );
    }
    return c.body(null, 204);
  })
  .all("/:id", methodNotAllowed("DELETE", "GET", "PATCH"));
