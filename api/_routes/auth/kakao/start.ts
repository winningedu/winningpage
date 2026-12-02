// POST /api/auth/kakao/start  { intent }
//
// 카카오 인가 주소를 만들고 state 쿠키(10분)를 건다. link(마이페이지 연결)는 로그인한 본인 토큰이 있어야 하고 선생님은 막는다.
//
//   200 { authorizeUrl }
//   400 VALIDATION_FAILED
//   401 UNAUTHENTICATED(link 인데 토큰이 없거나 틀림), 403 KAKAO_TEACHER_NOT_ALLOWED(link 를 선생님이)
//   500 INTERNAL_ERROR(카카오 환경변수 없음)

import { randomBytes } from "node:crypto";
import type { z } from "zod";
import {
  KAKAO_ERROR,
  KAKAO_INTENT,
  kakaoStartBody,
  type kakaoStartResponseSchema,
} from "../../../../shared/auth/kakao.js";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import { authorizeUrl } from "../../../_lib/auth/kakao/client.js";
import { setKakaoCookie } from "../../../_lib/auth/kakao/cookie.js";
import { isKakaoExcluded } from "../../../_lib/auth/kakao/links.js";
import { publicFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { publicRoute } from "../../../_lib/hono/public.js";
import { nodeHeaders } from "../../../_lib/hono/request.js";
import { validate } from "../../../_lib/hono/validate.js";
import { resolveUser } from "../../../_lib/httpAuth.js";
import { AUTH_REQUIRED_MESSAGE } from "../../../_lib/httpResponse.js";

const guard = publicRoute({
  unhandledMessage:
    "카카오 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
  logLabel: "[auth/kakao/start]",
  headers: { "Cache-Control": "no-store" },
});

export const start = publicFactory
  .createApp()
  .post("/", guard, validate("json", kakaoStartBody), async (c) => {
    const { intent } = c.req.valid("json");
    let userId: string | null = null;
    if (intent === KAKAO_INTENT.LINK) {
      const authed = await resolveUser({ headers: nodeHeaders(c) });
      if (!authed) {
        throw new ProblemError(
          401,
          AUTH_REQUIRED_MESSAGE,
          PROBLEM_CODE.UNAUTHENTICATED,
        );
      }
      c.set("userId", authed.userId);
      // 선생님은 아이디 로그인만 쓴다(결정 3). 관리자도 카카오 대상이 아니다(계약에 다른 코드가 없어 같은 403).
      if (await isKakaoExcluded(c.var.supabaseAdmin(), authed.userId)) {
        throw new ProblemError(
          403,
          "선생님 계정은 카카오 로그인을 연결할 수 없어요.",
          KAKAO_ERROR.TEACHER_NOT_ALLOWED,
        );
      }
      userId = authed.userId;
    }
    const nonce = randomBytes(32).toString("base64url");
    // 환경변수가 없으면 여기서 500 이고 쿠키는 걸지 않는다.
    const url = authorizeUrl(nonce);
    setKakaoCookie(c, "state", { nonce, intent, userId });
    return c.json({ authorizeUrl: url } satisfies z.output<
      typeof kakaoStartResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
