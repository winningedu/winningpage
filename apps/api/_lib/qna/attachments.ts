// 글 등록, 수정 때 붙일 대기 첨부를 검사한다(결정 20, 리뷰 12 N8). 검사를 통과해야 fn_qna_create_post, fn_qna_update_post 가 첨부를 글에 잇는다.
// 순서: 내 대기 행 읽기, Storage info 로 크기와 형식, 서명 URL 로 첫 8바이트를 읽어 첫 바이트(매직)가 행의 형식과 맞는지.
// 검사에서 거절하면 행을 먼저 차지(discarded_at)하고, 차지한 경우에만 파일을 지운다. 이미 글에 붙은 행의 파일을 지우지 않기 위해서다.
// 찾지 못한 id 는 여기서 거르지 않는다. DB 함수가 연결 수가 다르면 WC112 로 거절한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  QNA_BUCKET,
  QNA_UPLOAD_ERROR,
  type QnaMime,
} from "@winning/shared/qna/uploads.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { qnaDbError } from "#api/_lib/qna/dbError.js";

interface PendingUpload {
  id: string;
  path: string;
  mime: QnaMime;
  byte_size: number;
}

const HEAD_BYTES = 8;
const HEAD_SIGNED_SECONDS = 60;
const HEAD_TIMEOUT_MS = 5000;
const MAX_CACHE_SECONDS = 60;

/** 형식마다 파일 맨 앞 바이트. */
const MAGIC: Record<QnaMime, number[]> = {
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47],
  "application/pdf": [0x25, 0x50, 0x44, 0x46],
};

const CONTENT_MESSAGE = "올린 파일이 선택한 형식과 달라요. 다시 올려 주세요.";
const MISSING_MESSAGE = "올린 파일을 찾지 못했어요. 다시 올려 주세요.";
const UNAVAILABLE_MESSAGE =
  "파일을 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.";

/** Storage 가 준 Cache-Control 의 max-age(초). 값이 없거나 max-age 가 없으면 0 이다. */
function cacheSeconds(cacheControl: string | undefined): number {
  const match = /max-age=(\d+)/i.exec(cacheControl ?? "");
  return match ? Number(match[1]) : 0;
}

async function readHead(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, {
      headers: { Range: `bytes=0-${HEAD_BYTES - 1}` },
      signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
    });
    if (!response.ok || !response.body) return null;
    // 서버가 Range 를 무시하고 전체를 보내도 앞 8바이트만 읽고 닫는다.
    const reader = response.body.getReader();
    const head = new Uint8Array(HEAD_BYTES);
    let filled = 0;
    while (filled < HEAD_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = value.subarray(0, HEAD_BYTES - filled);
      head.set(part, filled);
      filled += part.length;
    }
    await reader.cancel();
    return head.subarray(0, filled);
  } catch {
    return null;
  }
}

/** 행을 먼저 차지하고, 차지한 경우에만 파일을 지운 뒤 거절한 첨부 id 를 실어 400 FILE_CONTENT 를 던다. */
async function rejectContent(
  db: SupabaseClient,
  uid: string,
  row: PendingUpload,
): Promise<never> {
  const { data, error } = await db
    .from("qna_attachments")
    .update({ discarded_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("owner_id", uid)
    .is("post_id", null)
    .is("discarded_at", null)
    .select("path");
  if (error) throw qnaDbError(error);
  const claimed = (data as { path: string }[] | null) ?? [];
  if (claimed.length > 0) {
    const { error: removeError } = await db.storage
      .from(QNA_BUCKET)
      .remove(claimed.map((item) => item.path));
    // 지우지 못해도 24시간 정리 크론이 다시 지운다.
    if (removeError) console.error("qna attachments remove failed");
  }
  // 어느 첨부를 지웠는지 알려 준다. 화면이 그 첨부만 목록에서 빼고 DELETE 를 부르지 않는다.
  throw new ProblemError(400, CONTENT_MESSAGE, QNA_UPLOAD_ERROR.FILE_CONTENT, {
    attachmentId: row.id,
  });
}

export async function attachUploads(
  db: SupabaseClient,
  uid: string,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const { data, error } = await db
    .from("qna_attachments")
    .select("id, path, mime, byte_size")
    .in("id", ids)
    .eq("owner_id", uid)
    .is("post_id", null)
    .is("discarded_at", null);
  if (error) throw qnaDbError(error);
  const bucket = db.storage.from(QNA_BUCKET);

  for (const row of (data as PendingUpload[] | null) ?? []) {
    const { data: info, error: infoError } = await bucket.info(row.path);
    if (infoError || !info) {
      throw new ProblemError(
        400,
        MISSING_MESSAGE,
        QNA_UPLOAD_ERROR.FILE_MISSING,
      );
    }
    const contentType = info.contentType?.split(";")[0]?.trim().toLowerCase();
    if (info.size !== Number(row.byte_size) || contentType !== row.mime) {
      await rejectContent(db, uid, row);
    }
    // 브라우저는 60초로 올린다. 더 길게 올린 파일은 숨김, 삭제 뒤에도 CDN 에 남을 수 있어 거절한다.
    if (cacheSeconds(info.cacheControl) > MAX_CACHE_SECONDS) {
      await rejectContent(db, uid, row);
    }

    const { data: signed, error: signError } = await bucket.createSignedUrl(
      row.path,
      HEAD_SIGNED_SECONDS,
    );
    const head = signed ? await readHead(signed.signedUrl) : null;
    if (signError || !head) {
      throw new ProblemError(
        503,
        UNAVAILABLE_MESSAGE,
        QNA_UPLOAD_ERROR.FILE_CHECK_UNAVAILABLE,
      );
    }
    const magic = MAGIC[row.mime];
    if (!magic.every((byte, index) => head[index] === byte)) {
      await rejectContent(db, uid, row);
    }
  }
}
