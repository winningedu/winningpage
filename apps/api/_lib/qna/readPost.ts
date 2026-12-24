// 보는 사람이 열 수 있는 글 한 건. 없는 글, 삭제 글, 남의 잠긴 글은 모두 null 이다(존재 여부를 알리지 않으려고 구분하지 않는다).

import type { SupabaseClient } from "@supabase/supabase-js";
import { qnaDbError } from "#api/_lib/qna/dbError.js";
import type { QnaPost } from "#api/_lib/qna/types.js";
import {
  isLocked,
  isMine,
  QNA_POST_COLUMNS,
} from "#api/_lib/qna/visibility.js";

export async function readViewablePost(
  db: SupabaseClient,
  id: string,
  uid: string | null,
): Promise<QnaPost | null> {
  const { data, error } = await db
    .from("qna_posts")
    .select(QNA_POST_COLUMNS)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw qnaDbError(error);
  const row = data as QnaPost | null;
  if (!row || (isLocked(row) && !isMine(row, uid))) return null;
  return row;
}
