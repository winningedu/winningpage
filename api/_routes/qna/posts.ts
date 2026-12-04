// /api/qna/posts. 계약은 shared/qna/posts.ts, 보기 규칙은 api/_lib/qna/visibility.ts.
// GET 목록, 상세는 로그인 없이 읽는다(Bearer 토큰이 있으면 본인 글을 알아본다). 모든 qna GET 은 no-store 다(비밀글 응답이 캐시에 남지 않게).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import {
  createPostBody,
  listQuery,
  type postDetailSchema,
  postIdParams,
  type postListSchema,
  type postSavedSchema,
  QNA_DB_ERROR,
  QNA_ERROR,
  QNA_PAGE_SIZE,
} from "../../../shared/qna/posts.js";
import { notifyConsultReceived } from "../../_lib/consult/notify.js";
import { escapeIlike } from "../../_lib/growth/ops/list.js";
import { baseFactory } from "../../_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";
import { nodeHeaders } from "../../_lib/hono/request.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { resolveUser } from "../../_lib/httpAuth.js";
import {
  AUTH_REQUIRED_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
} from "../../_lib/httpResponse.js";
import { attachUploads } from "../../_lib/qna/attachments.js";
import { qnaDbError } from "../../_lib/qna/dbError.js";
import { readViewablePost } from "../../_lib/qna/readPost.js";
import { assertQnaBoardOpen } from "../../_lib/qna/switch.js";
import {
  QNA_POST_COLUMNS,
  type QnaAttachmentRow,
  type QnaPostRow,
  toDetail,
  toListItem,
} from "../../_lib/qna/visibility.js";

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

interface AuthorProfile {
  name: string | null;
  tenant_id: string | null;
  school_name: string | null;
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

/** 잠기지 않은 글의 조건. or() 에는 고정된 열 조건과 회원 id(uuid)만 넣고 검색어는 넣지 않는다. */
const UNLOCKED = "and(is_secret.eq.false,hidden_at.is.null)";

export const posts = baseFactory
  .createApp()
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

    let query = c.var
      .supabaseAdmin()
      .from("qna_posts")
      .select(QNA_POST_COLUMNS, { count: "exact" })
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .range((page - 1) * QNA_PAGE_SIZE, page * QNA_PAGE_SIZE - 1);
    if (kind) query = query.eq("kind", kind);
    if (mine && uid) query = query.eq("author_id", uid);
    if (q) {
      query = query
        .or(uid ? `${UNLOCKED},author_id.eq.${uid}` : UNLOCKED)
        .ilike("title", `%${escapeIlike(q)}%`);
    }
    const { data, error, count } = await query;
    if (error) throw qnaDbError(error);

    return c.json({
      items: ((data as QnaPostRow[] | null) ?? []).map((row) =>
        toListItem(row, uid),
      ),
      total: count ?? 0,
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
    let attachments: QnaAttachmentRow[] | undefined;
    if (uid) {
      const { data, error } = await db
        .from("qna_attachments")
        .select("id, original_name, mime, byte_size")
        .eq("post_id", row.id)
        .is("detached_at", null)
        .order("created_at", { ascending: true });
      if (error) throw qnaDbError(error);
      attachments = (data as QnaAttachmentRow[] | null) ?? [];
    }
    return c.json(
      toDetail(row, uid, attachments) satisfies z.output<
        typeof postDetailSchema
      >,
    );
  })
  .all("/:id", methodNotAllowed("GET"));
