// /api/qna/posts. 계약은 shared/qna/posts.ts, 보기 규칙은 api/_lib/qna/visibility.ts.
// GET 목록, 상세는 로그인 없이 읽는다(Bearer 토큰이 있으면 본인 글을 알아본다). 모든 qna GET 은 no-store 다(비밀글 응답이 캐시에 남지 않게).

import type { z } from "zod";
import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import {
  listQuery,
  type postDetailSchema,
  postIdParams,
  type postListSchema,
  QNA_PAGE_SIZE,
} from "../../../shared/qna/posts.js";
import { escapeIlike } from "../../_lib/growth/ops/list.js";
import { baseFactory } from "../../_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";
import { nodeHeaders } from "../../_lib/hono/request.js";
import { validate } from "../../_lib/hono/validate.js";
import { resolveUser } from "../../_lib/httpAuth.js";
import { AUTH_REQUIRED_MESSAGE } from "../../_lib/httpResponse.js";
import { qnaDbError } from "../../_lib/qna/dbError.js";
import { readViewablePost } from "../../_lib/qna/readPost.js";
import {
  QNA_POST_COLUMNS,
  type QnaAttachmentRow,
  type QnaPostRow,
  toDetail,
  toListItem,
} from "../../_lib/qna/visibility.js";

const NO_STORE = { "Cache-Control": "no-store" };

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
  .all("/", methodNotAllowed("GET"))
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
