// GET /api/qna/attachments/:id. 첨부 하나의 60초 서명 내려받기 URL. 로그인 회원만, 글을 열 수 있는 사람만 받는다(보기 규칙은 apps/api/_lib/qna/visibility.ts).
// 대기 첨부(글에 안 붙음)와 수정에서 뺀 첨부는 404 다. 응답은 no-store 다.

import {
  type attachmentUrlSchema,
  QNA_BUCKET,
  QNA_SIGNED_URL_SECONDS,
  uploadIdParams,
} from "@winning/shared/qna/uploads.js";
import type { z } from "zod";
import { baseFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { qnaDbError } from "#api/_lib/qna/dbError.js";
import { readViewablePost } from "#api/_lib/qna/readPost.js";

interface AttachmentRef {
  path: string;
  original_name: string;
  post_id: string;
}

const guard = user({
  unhandledMessage: "첨부를 열지 못했어요.",
  logLabel: "qna/attachments",
  headers: { "Cache-Control": "no-store" },
});

export const attachments = baseFactory
  .createApp()
  .get("/:id", guard, validate("param", uploadIdParams), async (c) => {
    const { id } = c.req.valid("param");
    const db = c.var.supabaseAdmin;
    const { data, error } = await db
      .from("qna_attachments")
      .select("path, original_name, post_id")
      .eq("id", id)
      .not("post_id", "is", null)
      .is("detached_at", null)
      .maybeSingle();
    if (error) throw qnaDbError(error);
    const row = data as AttachmentRef | null;
    if (!row) throw notFound("첨부");
    if (!(await readViewablePost(db, row.post_id, c.var.user.id))) {
      throw notFound("첨부");
    }

    const { data: signed, error: signError } = await db.storage
      .from(QNA_BUCKET)
      .createSignedUrl(row.path, QNA_SIGNED_URL_SECONDS, {
        download: row.original_name,
      });
    if (signError || !signed) throw new Error("qna storage signed url");
    return c.json({ url: signed.signedUrl } satisfies z.output<
      typeof attachmentUrlSchema
    >);
  })
  .all("/:id", methodNotAllowed("GET"));
