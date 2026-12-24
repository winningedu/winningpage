// POST /api/qna/upload-url 와 DELETE /api/qna/uploads/:id. 계약은 packages/shared/qna/uploads.ts.
// 브라우저가 파일을 Storage 로 직접 올리고(서명 업로드 URL), 글 등록, 수정 때 attachmentIds 로 붙인다. 붙이기 전 검사는 apps/api/_lib/qna/attachments.ts.
// 경로는 서버가 uuid 로 만든다. 요청 문자열도 회원 id 도 경로에 넣지 않는다.

import { randomUUID } from "node:crypto";
import {
  checkUploadFile,
  cleanFileName,
  QNA_BUCKET,
  QNA_UPLOAD_ERROR,
  QNA_UPLOAD_HOURLY_LIMIT,
  QNA_UPLOAD_RATE_SCOPE,
  uploadIdParams,
  uploadUrlBody,
  type uploadUrlResponse,
} from "@winning/shared/qna/uploads.js";
import type { z } from "zod";
import { baseFactory } from "#api/_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { takeIpAttempt } from "#api/_lib/ipAttempt.js";
import { qnaDbError } from "#api/_lib/qna/dbError.js";
import { assertQnaBoardOpen } from "#api/_lib/qna/switch.js";

const FILE_MESSAGE = {
  [QNA_UPLOAD_ERROR.FILE_TYPE]: "JPG, PNG 이미지나 PDF 파일만 올릴 수 있어요.",
  [QNA_UPLOAD_ERROR.FILE_TOO_LARGE]: "파일은 30MB까지 올릴 수 있어요.",
} as const;

const guard = user({
  unhandledMessage: "업로드를 준비하지 못했어요.",
  logLabel: "qna/upload-url",
  headers: { "Cache-Control": "no-store" },
});

export const uploadUrl = baseFactory
  .createApp()
  .post("/", guard, validate("json", uploadUrlBody), async (c) => {
    const file = c.req.valid("json");
    const db = c.var.supabaseAdmin;
    const uid = c.var.user.id;
    await assertQnaBoardOpen(db);

    const invalid = checkUploadFile(file);
    if (invalid) {
      const message =
        invalid === QNA_UPLOAD_ERROR.FILE_TOO_LARGE
          ? FILE_MESSAGE[QNA_UPLOAD_ERROR.FILE_TOO_LARGE]
          : FILE_MESSAGE[QNA_UPLOAD_ERROR.FILE_TYPE];
      throw new ProblemError(400, message, invalid);
    }

    // 한도의 키는 IP 가 아니라 회원 id 다(fn_take_ip_attempt 의 p_ip 칸을 회원별 시간 창 세기에 쓴다).
    const allowed = await takeIpAttempt(db, uid, {
      scope: QNA_UPLOAD_RATE_SCOPE,
      max: QNA_UPLOAD_HOURLY_LIMIT,
      windowSeconds: 3600,
    });
    if (!allowed) {
      throw new ProblemError(
        429,
        "업로드 요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.",
        QNA_UPLOAD_ERROR.UPLOAD_RATE_LIMITED,
      );
    }

    // checkUploadFile 이 확장자와 형식의 짝을 이미 확인했다.
    const extension = file.fileName
      .slice(file.fileName.lastIndexOf(".") + 1)
      .toLowerCase();
    const path = `${randomUUID()}.${extension}`;
    // 옵션 없이 부른다(upsert 끔). 같은 경로를 덮어쓰지 못한다.
    const { data: signed, error: signError } = await db.storage
      .from(QNA_BUCKET)
      .createSignedUploadUrl(path);
    if (signError || !signed) throw new Error("qna storage signed upload url");

    const { data: row, error } = await db
      .from("qna_attachments")
      .insert({
        owner_id: uid,
        path,
        original_name: cleanFileName(file.fileName),
        mime: file.mimeType,
        byte_size: file.byteSize,
      })
      .select("id")
      .single();
    if (error) throw qnaDbError(error);

    return c.json({
      attachmentId: (row as { id: string }).id,
      path,
      token: signed.token,
      signedUrl: signed.signedUrl,
    } satisfies z.output<typeof uploadUrlResponse>);
  })
  .all("/", methodNotAllowed("POST"));

const discardGuard = user({
  unhandledMessage: "첨부를 취소하지 못했어요.",
  logLabel: "qna/uploads",
  headers: { "Cache-Control": "no-store" },
});

export const uploads = baseFactory
  .createApp()
  .delete(
    "/:id",
    discardGuard,
    validate("param", uploadIdParams),
    async (c) => {
      const { id } = c.req.valid("param");
      const db = c.var.supabaseAdmin;
      // 행을 먼저 차지하고, 차지한 경우에만 파일을 지운다. 이미 글에 붙은 첨부의 파일을 지우지 않는다.
      const { data, error } = await db
        .from("qna_attachments")
        .update({ discarded_at: new Date().toISOString() })
        .eq("id", id)
        .eq("owner_id", c.var.user.id)
        .is("post_id", null)
        .is("discarded_at", null)
        .select("path");
      if (error) throw qnaDbError(error);
      const claimed = (data as { path: string }[] | null) ?? [];
      const first = claimed[0];
      if (!first) throw notFound("첨부");

      const { error: removeError } = await db.storage
        .from(QNA_BUCKET)
        .remove([first.path]);
      // 지우지 못해도 24시간 정리 크론이 다시 지운다.
      if (removeError) console.error(`qna/uploads remove failed id=${id}`);
      return c.body(null, 204);
    },
  )
  .all("/:id", methodNotAllowed("DELETE"));
