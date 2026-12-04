// 게시판 스위치. app_settings.qna_board_enabled 가 boolean true 일 때만 글쓰기와 업로드 URL 발급이 열린다.
// 행이 없거나 boolean 이 아니면 닫힘이다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { qnaDbError } from "./dbError.js";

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
