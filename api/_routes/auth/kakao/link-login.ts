// POST /api/auth/kakao/link-login  { password }
//
// 카카오 이메일로 이미 가입을 마친 회원(콜백 결과 link_required)이 비밀번호를 한 번 넣어 카카오를 연결한다.
// 아이디는 임시 보관 쿠키(mode link)의 카카오 이메일이다. 로그인은 /api/auth/login 과 같은 attemptLogin 이라 잠금과 문구가 같다.
// 로그인에 성공하면 선생님, 이미 다른 카카오가 있는 회원, 그사이 다른 회원에 연결된 카카오는 연결하지 않고 세션만 준다(linked:false).
//
//   200 { session, linked }
//   400 VALIDATION_FAILED / CLIENT_IP_MISSING
//   401 KAKAO_PENDING_MISSING / INVALID { failCount }, 403 EMAIL_NOT_CONFIRMED, 409 KAKAO_PENDING_MODE_MISMATCH,
//   429 LOCKED (Retry-After), 503 RETRY

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import {
  KAKAO_ERROR,
  KAKAO_PENDING_MODE,
  kakaoLinkLoginBody,
  type kakaoLinkLoginResponseSchema,
} from "../../../../shared/auth/kakao.js";
import {
  LOGIN_CLIENT_IP_MISSING_MESSAGE,
  LOGIN_ERROR,
} from "../../../../shared/auth/login.js";
import { auditKakaoLink } from "../../../_lib/auth/kakao/audit.js";
import {
  clearKakaoCookie,
  readKakaoCookie,
} from "../../../_lib/auth/kakao/cookie.js";
import { insertLink, isKakaoExcluded } from "../../../_lib/auth/kakao/links.js";
import { notifyKakaoLink } from "../../../_lib/auth/kakao/notify.js";
import {
  attemptLogin,
  createLoginAuthClient,
} from "../../../_lib/auth/login.js";
import { publicFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { publicRoute } from "../../../_lib/hono/public.js";
import { nodeHeaders } from "../../../_lib/hono/request.js";
import { validate } from "../../../_lib/hono/validate.js";
import { getClientIp } from "../../../_lib/phoneCode.js";

const guard = publicRoute({
  unhandledMessage: "잠시 후 다시 시도해 주세요.",
  logLabel: "[auth/kakao/link-login]",
  headers: { "Cache-Control": "no-store" },
});

/**
 * 로그인한 회원에 카카오를 연결한다. 선생님, 관리자이거나 키(회원 하나에 카카오 하나, 카카오 하나에 회원 하나)가 막으면
 * 연결하지 않는다.
 */
async function linkAfterLogin(
  db: SupabaseClient,
  userId: string,
  kakaoId: number,
): Promise<boolean> {
  if (await isKakaoExcluded(db, userId)) return false;
  if ((await insertLink(db, userId, kakaoId)) !== "linked") return false;
  auditKakaoLink({
    event: "link",
    source: "link-login",
    userId,
    kakaoId,
    outcome: "linked",
  });
  await notifyKakaoLink(db, userId, "kakaoLinked", new Date());
  return true;
}

export const linkLogin = publicFactory
  .createApp()
  .post("/", guard, validate("json", kakaoLinkLoginBody), async (c) => {
    const { password } = c.req.valid("json");
    const saved = readKakaoCookie(c, "pending");
    if (!saved) {
      throw new ProblemError(
        401,
        "카카오 정보가 만료되었어요. 카카오 로그인을 다시 해 주세요.",
        KAKAO_ERROR.PENDING_MISSING,
      );
    }
    if (saved.mode !== KAKAO_PENDING_MODE.LINK) {
      throw new ProblemError(
        409,
        "카카오 로그인을 다시 해 주세요.",
        KAKAO_ERROR.PENDING_MODE_MISMATCH,
      );
    }
    const ip = getClientIp({ headers: nodeHeaders(c) });
    if (!ip) {
      throw new ProblemError(
        400,
        LOGIN_CLIENT_IP_MISSING_MESSAGE,
        LOGIN_ERROR.CLIENT_IP_MISSING,
      );
    }
    const authClient = createLoginAuthClient(ip);
    const db = c.var.supabaseAdmin();

    const result = await attemptLogin(db, {
      identifier: saved.email,
      password,
      ip,
      signIn: async (email, pw) =>
        authClient.auth.signInWithPassword({ email, password: pw }),
    });
    if (!result.ok) {
      if (result.retryAfterSeconds !== undefined) {
        c.header("Retry-After", String(result.retryAfterSeconds));
      }
      throw new ProblemError(
        result.status,
        result.message,
        result.code,
        result.extra,
      );
    }
    c.set("userId", result.userId);

    const linked = await linkAfterLogin(db, result.userId, saved.kakaoId);
    clearKakaoCookie(c, "pending");
    return c.json({ session: result.session, linked } satisfies z.output<
      typeof kakaoLinkLoginResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
