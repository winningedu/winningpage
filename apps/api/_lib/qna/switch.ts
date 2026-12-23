// 게시판 스위치. app_settings.qna_board_enabled 가 boolean true 일 때만 글쓰기와 업로드 URL 발급이 열린다.
// 행이 없거나 boolean 이 아니면 닫힘이다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { QNA_ERROR } from "@winning/shared/qna/posts.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { qnaDbError } from "#api/_lib/qna/dbError.js";

export async function readQnaBoardEnabled(
  db: SupabaseClient,
): Promise<boolean> {
  const { data, error } = await db
    .from("app_settings")
    .select("value")
    .eq("key", "qna_board_enabled")
    .maybeSingle();
  if (error) throw qnaDbError(error);
  return data?.value === true;
}

/** 닫혀 있으면 403 BOARD_CLOSED. 글 등록, 수정, 업로드 URL 발급이 맨 먼저 부른다(삭제와 업로드 취소는 부르지 않는다). */
export async function assertQnaBoardOpen(db: SupabaseClient): Promise<void> {
  if (await readQnaBoardEnabled(db)) return;
  throw new ProblemError(
    403,
    "지금은 문의를 접수하지 않아요.",
    QNA_ERROR.BOARD_CLOSED,
  );
}
