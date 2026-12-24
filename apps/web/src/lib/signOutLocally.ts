import { clearAllDrafts } from "@/lib/diagnosisDraft";
import { queryClient } from "@/lib/queryClient";
import { supabase } from "@/lib/supabase";

export const HEADER_PROFILE_CACHE_KEY = "winning-header-profile";

const LOGOUT_FALLBACK_TIMEOUT_MS = 1800;

function clearSupabaseAuthStorage() {
  // 공용 PC에 학습진단 초안(성적, 목표 학교)이 남지 않게 함께 지운다.
  clearAllDrafts();
  try {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      const keys = Array.from({ length: storage.length }, (_, i) =>
        storage.key(i),
      );
      for (const key of keys) {
        if (
          key?.startsWith("sb-") ||
          key?.includes("supabase") ||
          key?.includes("auth-token") ||
          key === HEADER_PROFILE_CACHE_KEY
        ) {
          storage.removeItem(key);
        }
      }
    }
  } catch (error) {
    console.error("브라우저 세션 정리 오류:", error);
  }
}

/** 이 브라우저만 로그아웃한다. 화면 이동은 부른 쪽이 한다. */
export async function signOutLocally() {
  clearSupabaseAuthStorage();

  try {
    await Promise.race([
      supabase.auth.signOut({ scope: "local" }),
      new Promise((resolve) =>
        window.setTimeout(resolve, LOGOUT_FALLBACK_TIMEOUT_MS),
      ),
    ]);
  } catch (error) {
    console.error("로그아웃 오류:", error);
  }

  // 1차 정리는 supabase의 SIGNED_OUT 이벤트 구독(queryClient.ts)이 담당한다. 여기 호출은
  // signOut이 제한 시간 안에 응답하지 않아 이벤트보다 화면 이동이 먼저인 경우의 안전장치다.
  // signOut 시도가 끝난 뒤에 비워야 진행 중이던 조회가 캐시를 다시 채우지 않는다.
  queryClient.clear();

  clearSupabaseAuthStorage();
}
