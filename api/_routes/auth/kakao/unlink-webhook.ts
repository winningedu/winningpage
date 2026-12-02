// GET, POST /api/auth/kakao/unlink-webhook
// Authorization: KakaoAK <KAKAO_ADMIN_KEY>
//
// 카카오 연결 끊기 웹훅. 회원이 카카오 쪽에서 앱 연결을 끊으면 카카오가 user_id(카카오 회원번호)를 보낸다.
// 그 회원번호의 연결 행을 지우고 늘 200 으로 빨리 답한다(카카오는 3초 안의 200 을 기다린다). 알림톡은 보내지 않는다.
// 로그에는 회원번호 원문 대신 HMAC(hashKakaoId)만 남긴다.
//
//   200 (회원번호가 없거나 틀려도, 지우기가 실패해도. 실패는 로그만)
//   401 UNAUTHENTICATED(헤더가 없거나 틀림), 500 INTERNAL_ERROR(KAKAO_ADMIN_KEY 없음)

import type { Context } from "hono";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import { auditKakaoLink, hashKakaoId } from "../../../_lib/auth/kakao/audit.js";
import { requireEnv } from "../../../_lib/auth/kakao/env.js";
import { deleteLinkByKakaoId } from "../../../_lib/auth/kakao/links.js";
import { safeEqual } from "../../../_lib/cronAuth.js";
import { publicFactory } from "../../../_lib/hono/factory.js";
import { ProblemError, problemResponse } from "../../../_lib/hono/problem.js";
import { publicRoute } from "../../../_lib/hono/public.js";
import { AUTH_REQUIRED_MESSAGE } from "../../../_lib/httpResponse.js";

const LOG_LABEL = "[auth/kakao/unlink-webhook]";

const guard = publicRoute({
  unhandledMessage: "요청을 처리하지 못했습니다.",
  logLabel: LOG_LABEL,
  headers: { "Cache-Control": "no-store" },
});

// Hono 는 HEAD 를 GET 핸들러로 보낸다. HEAD 하나로 연결 행이 지워지지 않게 GET, POST 만 받는다.
const ALLOW = "GET, POST";

function notAllowed(c: Context): Response {
  c.header("Allow", ALLOW);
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

/** 쿼리, 또는 POST 의 form 본문에서 카카오 회원번호. 양의 안전 정수가 아니면 null. */
async function readKakaoUserId(c: Context): Promise<number | null> {
  let raw = c.req.query("user_id");
  if (c.req.method === "POST") {
    const body = await c.req.parseBody().catch(() => ({}));
    const fromBody = (body as Record<string, unknown>).user_id;
    if (typeof fromBody === "string") raw = fromBody;
  }
  if (!raw || !/^[1-9][0-9]*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

export const unlinkWebhook = publicFactory
  .createApp()
  .on(["GET", "POST"], "/", guard, rejectHead, async (c) => {
    const expected = `KakaoAK ${requireEnv("KAKAO_ADMIN_KEY")}`;
    if (!safeEqual(c.req.header("authorization") ?? "", expected)) {
      throw new ProblemError(
        401,
        AUTH_REQUIRED_MESSAGE,
        PROBLEM_CODE.UNAUTHENTICATED,
      );
    }
    const kakaoId = await readKakaoUserId(c);
    if (kakaoId === null) {
      console.warn(`${LOG_LABEL} ignored reason=bad_user_id`);
      return c.body(null, 200);
    }
    try {
      const userId = await deleteLinkByKakaoId(c.var.supabaseAdmin(), kakaoId);
      if (userId === null) {
        console.info(
          `${LOG_LABEL} no link kakao_id_hash=${hashKakaoId(kakaoId)}`,
        );
      } else {
        auditKakaoLink({
          event: "unlink",
          source: "webhook",
          userId,
          kakaoId,
          outcome: "unlinked",
        });
      }
    } catch (error) {
      console.error(
        `${LOG_LABEL} delete failed kakao_id_hash=${hashKakaoId(kakaoId)}`,
        error instanceof Error ? error.message : "unknown",
      );
    }
    return c.body(null, 200);
  })
  .all("/", notAllowed);
