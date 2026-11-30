import { ApiError } from "@/lib/http/client";
import { supabase } from "@/lib/supabase";

/** 세션이 없으면 요청을 보내지 않고 안내 문구로 실패한다. */
export async function requireSession() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    throw new ApiError({
      status: 401,
      code: "UNAUTHENTICATED",
      detail: "로그인이 필요해요.",
    });
  }
}
