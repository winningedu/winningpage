// GET /api/session-check
// Authorization: Bearer <access_token>
//
// 동시 로그인 정책(prod: 계정당 1세션, Supabase "single session per user" 토글 +
// JWT expiry 300s, 그 설정 자체는 코드 밖, 이 라우트의 범위가 아니다) 하에서,
// 킥당한 탭이 "내가 지금도 유효한 세션인지"를 물어보는 엔드포인트다. 판정은 조회뿐이고,
// 유효한 세션이면 부수적으로 profiles.last_seen_at(최근 접속)을 30분에 한 번 적는다
// (결정 105). 같은 호출에서 회원별 15분 칸 1행 로그인 기록(profile_login_slots)도 남긴다(분석 grill Q1).
// 칸 기록은 30분 간격과 따로 판단한다(칸마다 한 줄이라 다음 칸에 오면 새 행이 생긴다).
// 두 기록 모두 실패해도 응답을 바꾸지 않고, 폐기된 세션에서는 적지 않는다.
// 탭 focus 시(refetchOnWindowFocus) 클라이언트가 이 라우트를 부른다, 폴링,
// Realtime 없음(apps/web/src/lib/queryClient.ts sessionCheckQueryOptions 참고).
//
// 판정 정밀 구분이 이 라우트의 전부다: 서버가 실제로 그 세션을 강제 종료한
// 경우(GoTrue의 session_not_found)만 "킥"으로 단정할 수 있다. 그 외(토큰 자체가
// 없음, 이미 만료됨, 서명 불일치 등)는 "그냥 로그아웃 상태"와 구분이 안 되므로
// 여기서 킥이라 우기면 안 된다, 오탐 방지가 이 라우트의 유일한 존재 이유다.
//
// 응답 규격(problem, 계약은 packages/shared/account/session-check.ts)
//   200 {}
//   401 SESSION_REVOKED  , 서버가 이 세션을 명시적으로 폐기함. 클라이언트는 이 코드만 보고 킥 확정 후 signOut 후
//                            메인 이동 후 안내 다이얼로그.
//   401 UNAUTHENTICATED  , 그 외 전부(토큰 없음/만료/무효). 클라이언트는 조용히 무시한다(오탐 금지).
//
// publicRoute + 수동 검증인 이유: user() 는 실패 사유를 구분하지 않고 항상 UNAUTHENTICATED 401 하나로 뭉갠다
// (apps/api/_lib/hono/user.ts), 이 라우트는 그 사유(session_not_found 여부) 자체가 응답의 전부이므로 resolveUser 를 쓸 수 없고,
// getUser 호출을 직접 해서 에러 객체를 들여다봐야 한다.

import {
  isAuthApiError,
  isAuthSessionMissingError,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { startEarly } from "@winning/core/concurrency/startEarly.js";
import {
  SESSION_CHECK_CODE,
  type sessionCheckResponse,
} from "@winning/shared/account/session-check.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { getBearerToken } from "#api/_lib/serviceAccess.js";

// 최근 접속 기록은 사용자당 이 간격에 한 번만 적는다(focus마다 불리는 라우트라서).
const LAST_SEEN_THROTTLE_MS = 30 * 60 * 1000;

// 로그인 기록 한 칸의 길이. profile_login_slots 의 date_bin 15분과 맞춘다.
const LOGIN_SLOT_MS = 15 * 60 * 1000;

/**
 * auth.getUser(jwt)가 던진(정확히는 { error }로 돌려준) 에러를 킥 판정 코드로
 * 분류한다.
 *
 * ⚠️ supabase-js(설치 버전 2.110.0 기준) auth-js의 handleError는 GoTrue REST가
 * 응답한 error_code "session_not_found"를 가로채 AuthApiError가 아니라
 * `AuthSessionMissingError`로 재포장해 던진다(auth-js dist/main/lib/fetch.js의
 * handleError, `errorCode === 'session_not_found'` 분기, code/name 모두
 * AuthApiError와 다르고 isAuthApiError()도 false를 반환한다). 그래서
 * `isAuthSessionMissingError(error)`를 1차 판정으로 쓴다, 이 라우트는 항상
 * `getUser(token)`처럼 jwt 인자를 직접 넘겨 호출하므로(토큰이 없으면 이 함수를
 * 부르기 전에 이미 401로 반환한다), AuthSessionMissingError가 나올 수 있는
 * 유일한 경로가 이 session_not_found 분기다, jwt 없이 호출할 때만 타는 "세션
 * 자체가 없음" 분기(_getUser의 `_useSession` 경로)는 여기서 아예 발생하지
 * 않는다.
 *
 * `isAuthApiError(error) && error.code === "session_not_found"` 체크는 폴백으로
 * 남겨둔다, 위 가로채기는 auth-js 내부 구현이라 버전에 따라 없을 수 있고,
 * 그런 버전에서는 원래 AuthApiError가 그대로 넘어온다.
 *
 * 이 두 갈래 중 어느 쪽에도 걸리지 않으면(만료,서명 불일치,네트워크 예외 등)
 * 전부 UNAUTHENTICATED로 뭉뚱그린다, 킥 오탐을 만들 바에야 조용한 로그아웃
 * 쪽으로 기울인다(배정 메시지의 "그 외는 현행대로 조용히" 원칙).
 */
export function classifyAuthError(
  error: unknown,
):
  | typeof SESSION_CHECK_CODE.SESSION_REVOKED
  | typeof PROBLEM_CODE.UNAUTHENTICATED {
  if (isAuthSessionMissingError(error)) {
    return SESSION_CHECK_CODE.SESSION_REVOKED;
  }
  if (isAuthApiError(error) && error.code === "session_not_found") {
    return SESSION_CHECK_CODE.SESSION_REVOKED;
  }
  return PROBLEM_CODE.UNAUTHENTICATED;
}

// 이 응답은 매 focus마다 최신 판정이어야 한다, 프록시,브라우저 캐시가 이전 200(또는 이전 401)을 재사용하면
// 킥 감지가 그 캐시 수명만큼 지연된다(apps/api/_routes/performance/evaluate.ts와 같은 관례).
const guard = publicRoute({
  unhandledMessage: "세션 확인 중 오류가 발생했습니다.",
  logLabel: "session-check",
  headers: { "Cache-Control": "no-store" },
});

// 최근 접속 기록은 부가 기능이다. 실패해도 킥 판정 응답은 바꾸지 않는다(예외도 던지지 않는다).
async function stampLastSeen(supabaseAdmin: SupabaseClient, userId: string) {
  try {
    const now = Date.now();
    const { error } = await supabaseAdmin
      .from("profiles")
      .update({ last_seen_at: new Date(now).toISOString() })
      .eq("id", userId)
      .or(
        `last_seen_at.is.null,last_seen_at.lt.${new Date(now - LAST_SEEN_THROTTLE_MS).toISOString()}`,
      );
    if (error) console.warn("session-check: last_seen_at 기록 실패", error);
  } catch (thrown) {
    console.warn("session-check: last_seen_at 기록 예외", thrown);
  }
}

// 로그인 기록도 부가 기능이다. 15분 칸의 시작 순간을 적고 기본 키 (profile_id, slot_start) 에
// on conflict do nothing 이라 칸마다 한 줄이다. 하루로 묶는 일은 조회 때 보는 사람 시간대로 한다.
// 기준(2000-01-01 UTC)이 15분의 배수라 epoch 를 15분으로 내림하면 DB 의 date_bin 과 같다.
async function recordLoginSlot(supabaseAdmin: SupabaseClient, userId: string) {
  try {
    const slotStart = new Date(
      Math.floor(Date.now() / LOGIN_SLOT_MS) * LOGIN_SLOT_MS,
    ).toISOString();
    const { error } = await supabaseAdmin
      .from("profile_login_slots")
      .upsert(
        { profile_id: userId, slot_start: slotStart },
        { onConflict: "profile_id,slot_start", ignoreDuplicates: true },
      );
    if (error) console.warn("session-check: 로그인 기록 실패", error);
  } catch (thrown) {
    console.warn("session-check: 로그인 기록 예외", thrown);
  }
}

export const sessionCheck = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const token = getBearerToken({ headers: nodeHeaders(c) });
    if (!token) {
      throw new ProblemError(
        401,
        "로그인이 필요합니다.",
        PROBLEM_CODE.UNAUTHENTICATED,
      );
    }

    const supabaseAdmin = c.var.supabaseAdmin();
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user?.id) {
      const code = classifyAuthError(error);
      throw new ProblemError(
        401,
        code === SESSION_CHECK_CODE.SESSION_REVOKED
          ? "다른 기기에서 로그인되어 이 세션은 종료되었습니다."
          : "로그인이 필요합니다.",
        code,
      );
    }

    // 두 기록은 서로 기다릴 이유가 없어 함께 시작한다. 둘 다 실패를 삼키므로 응답은 그대로다.
    const lastSeen = startEarly(stampLastSeen(supabaseAdmin, data.user.id));
    const loginSlot = startEarly(recordLoginSlot(supabaseAdmin, data.user.id));
    await lastSeen;
    await loginSlot;

    return c.json({} satisfies z.output<typeof sessionCheckResponse>);
  })
  .all("/", methodNotAllowed("GET"));
