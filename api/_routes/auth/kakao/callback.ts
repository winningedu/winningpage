// GET /api/auth/kakao/callback?code=&state=  (취소, 실패면 error=)
//
// 카카오 인가 뒤 브라우저가 오는 곳. JSON 으로 답하지 않고 늘 <사이트>/login/kakao?result=<결과>&intent=<출발> 로 302 한다.
// 사이트 주소 환경변수가 없을 때만 보낼 곳이 없어 500 이다. 결과 규칙(CONTRACT 4절, 순서대로):
//   1. error=access_denied 는 cancelled. 그 밖의 error, state 없음이나 불일치, 카카오 호출 실패는 error.
//   2. intent=link: 다른 회원에 연결된 카카오 linked_to_other, 이 회원에게 다른 카카오가 있으면 already_linked, 아니면 연결하고 linked.
//   3. 연결된 카카오: 세션을 발급해 세션 교환 쿠키에 넣고 session.
//   4. 카카오 이메일이 없거나 인증, 유효하지 않으면 email_unverified(아무것도 두지 않는다).
//   5. 그 이메일로 가입을 마친 회원이 있으면 link 임시 보관(회원번호와 이메일만), link_required.
//   6. 끝나지 않은 이메일 가입이 지울 수 없는 계정(관리자, 선생님 등)이면 error. 그 밖은 signup 임시 보관(미리 채울 값), signup.
// state 가 맞지 않으면 출발을 모르므로 intent=login 이다. 실패 원인은 개인정보 없이 서버 로그에만 남긴다.

import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Context } from "hono";
import type { z } from "zod";
import {
  KAKAO_INTENT,
  KAKAO_PENDING_MODE,
  KAKAO_RESULT,
  type kakaoIntentSchema,
  type kakaoResultSchema,
} from "../../../../shared/auth/kakao.js";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import { auditKakaoLink } from "../../../_lib/auth/kakao/audit.js";
import {
  exchangeCode,
  fetchKakaoUser,
} from "../../../_lib/auth/kakao/client.js";
import {
  clearKakaoCookie,
  readKakaoCookie,
  setKakaoCookie,
} from "../../../_lib/auth/kakao/cookie.js";
import { siteOrigin } from "../../../_lib/auth/kakao/env.js";
import { checkSignupLeftover } from "../../../_lib/auth/kakao/leftover.js";
import {
  findUserByKakaoId,
  insertLink,
} from "../../../_lib/auth/kakao/links.js";
import { notifyKakaoLink } from "../../../_lib/auth/kakao/notify.js";
import { toPrefill, verifiedEmail } from "../../../_lib/auth/kakao/profile.js";
import { issueSession } from "../../../_lib/auth/kakao/session.js";
import { type PublicEnv, publicFactory } from "../../../_lib/hono/factory.js";
import { problemResponse } from "../../../_lib/hono/problem.js";
import { publicRoute } from "../../../_lib/hono/public.js";
import { nodeHeaders } from "../../../_lib/hono/request.js";
import { getClientIp } from "../../../_lib/phoneCode.js";

type KakaoResult = z.output<typeof kakaoResultSchema>;
type KakaoIntent = z.output<typeof kakaoIntentSchema>;

const LOG_LABEL = "[auth/kakao/callback]";

/** check_email_signup_state 가운데 새 가입으로 가는 값. taken 은 link 로 간다. */
const SIGNUP_STATES = new Set([
  "available",
  "resumable_unverified",
  "resumable_verified",
]);

const guard = publicRoute({
  unhandledMessage:
    "카카오 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
  logLabel: LOG_LABEL,
  headers: { "Cache-Control": "no-store" },
});

// Hono 는 HEAD 를 GET 핸들러로 보낸다. HEAD 하나가 인가 코드를 써 버리거나 연결 행을 넣지 않게 GET 만 받는다.
function notAllowed(c: Context): Response {
  c.header("Allow", "GET");
  return problemResponse(
    c,
    405,
    "Method not allowed",
    PROBLEM_CODE.METHOD_NOT_ALLOWED,
  );
}

const rejectHead = publicFactory.createMiddleware(async (c, next) => {
  if (c.req.method === "HEAD") return notAllowed(c);
  await next();
});

function sameNonce(saved: string, received: string): boolean {
  const a = Buffer.from(saved);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

function logFailure(reason: string, error?: unknown): void {
  console.error(
    `${LOG_LABEL} error reason=${reason}`,
    ...(error === undefined
      ? []
      : [error instanceof Error ? error.message : "unknown"]),
  );
}

/** 2. 마이페이지 연결. 키(회원 하나에 카카오 하나, 카카오 하나에 회원 하나)가 충돌을 판정한다. */
async function linkFromMypage(
  db: SupabaseClient,
  userId: string,
  kakaoId: number,
): Promise<KakaoResult> {
  const owner = await findUserByKakaoId(db, kakaoId);
  // 같은 카카오를 다시 연결하면 이미 된 것이다. 행과 알림톡을 다시 만들지 않는다.
  if (owner === userId) return KAKAO_RESULT.LINKED;
  if (owner !== null) return KAKAO_RESULT.LINKED_TO_OTHER;
  const outcome = await insertLink(db, userId, kakaoId);
  if (outcome === "kakao_taken") return KAKAO_RESULT.LINKED_TO_OTHER;
  if (outcome === "user_taken") return KAKAO_RESULT.ALREADY_LINKED;
  auditKakaoLink({
    event: "link",
    source: "mypage",
    userId,
    kakaoId,
    outcome: "linked",
  });
  await notifyKakaoLink(db, userId, "kakaoLinked", new Date());
  return KAKAO_RESULT.LINKED;
}

/** 2 ~ 6. 인가 코드를 카카오 회원으로 바꾸고 결과를 정한다. 던지면 error 다. */
async function decide(
  c: Context<PublicEnv>,
  intent: KakaoIntent,
  linkUserId: string | null,
  code: string,
): Promise<KakaoResult> {
  const { kakaoId, account } = await fetchKakaoUser(await exchangeCode(code));
  const db = c.var.supabaseAdmin();

  if (intent === KAKAO_INTENT.LINK) {
    if (!linkUserId) throw new Error("link state without user");
    return linkFromMypage(db, linkUserId, kakaoId);
  }

  const owner = await findUserByKakaoId(db, kakaoId);
  if (owner !== null) {
    const ip = getClientIp({ headers: nodeHeaders(c) });
    if (!ip) throw new Error("client ip missing");
    setKakaoCookie(c, "session", await issueSession(db, owner, ip));
    return KAKAO_RESULT.SESSION;
  }

  const email = verifiedEmail(account);
  if (!email) return KAKAO_RESULT.EMAIL_UNVERIFIED;

  const { data: state, error } = await db.rpc("check_email_signup_state", {
    p_email: email,
  });
  if (error) throw new Error("check_email_signup_state failed");
  if (state === "taken") {
    setKakaoCookie(c, "pending", {
      mode: KAKAO_PENDING_MODE.LINK,
      email,
      name: null,
      phone: null,
      birthDate: null,
      gender: null,
      kakaoId,
    });
    return KAKAO_RESULT.LINK_REQUIRED;
  }
  if (typeof state !== "string" || !SIGNUP_STATES.has(state)) {
    throw new Error("unexpected email signup state");
  }
  // 끝나지 않은 이메일 가입은 가입 때 지워진다. 지울 수 없는 계정(관리자, 선생님 등)이면 가입을 넘기지 않는다.
  if (
    state !== "available" &&
    (await checkSignupLeftover(db, email)).outcome === "refused"
  ) {
    logFailure("leftover_refused");
    return KAKAO_RESULT.ERROR;
  }
  setKakaoCookie(c, "pending", {
    mode: KAKAO_PENDING_MODE.SIGNUP,
    email,
    ...toPrefill(account),
    kakaoId,
  });
  return KAKAO_RESULT.SIGNUP;
}

export const callback = publicFactory
  .createApp()
  .get("/", guard, rejectHead, async (c) => {
    // 보낼 곳이 없으면 302 를 만들 수 없다. 이때만 problem 500 이다(환경변수 이름은 서버 로그).
    const origin = siteOrigin();
    const land = (result: KakaoResult, intent: KakaoIntent) => {
      const url = new URL("/login/kakao", origin);
      url.searchParams.set("result", result);
      url.searchParams.set("intent", intent);
      return c.redirect(url.toString(), 302);
    };

    const query = c.req.query();
    let saved: ReturnType<typeof readKakaoCookie<"state">> = null;
    try {
      saved = readKakaoCookie(c, "state");
      clearKakaoCookie(c, "state");
    } catch (error) {
      logFailure("state_unreadable", error);
    }
    const stateOk =
      saved !== null &&
      query.state !== undefined &&
      sameNonce(saved.nonce, query.state);
    const intent = saved && stateOk ? saved.intent : KAKAO_INTENT.LOGIN;

    if (query.error === "access_denied") {
      return land(KAKAO_RESULT.CANCELLED, intent);
    }
    if (query.error !== undefined) {
      logFailure("kakao_error");
      return land(KAKAO_RESULT.ERROR, intent);
    }
    if (!saved || !stateOk || !query.code) {
      logFailure(stateOk ? "code_missing" : "state_mismatch");
      return land(KAKAO_RESULT.ERROR, intent);
    }
    try {
      return land(await decide(c, intent, saved.userId, query.code), intent);
    } catch (error) {
      logFailure("exception", error);
      return land(KAKAO_RESULT.ERROR, intent);
    }
  })
  .all("/", notAllowed);
