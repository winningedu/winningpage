// POST /api/auth/kakao/session
//
// 콜백이 세션 교환 쿠키(60초)에 넣어 둔 Supabase 세션을 한 번 돌려주고 쿠키를 지운다. 세션은 주소에 싣지 않는다.
//
//   200 { session }
//   401 KAKAO_SESSION_MISSING(쿠키가 없거나 만료, 위변조)

import type { z } from "zod";
import {
  KAKAO_ERROR,
  type kakaoSessionResponseSchema,
} from "../../../../shared/auth/kakao.js";
import {
  clearKakaoCookie,
  readKakaoCookie,
} from "../../../_lib/auth/kakao/cookie.js";
import { publicFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { publicRoute } from "../../../_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage:
    "카카오 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
  logLabel: "[auth/kakao/session]",
  headers: { "Cache-Control": "no-store" },
});

export const session = publicFactory
  .createApp()
  .post("/", guard, async (c) => {
    const issued = readKakaoCookie(c, "session");
    if (!issued) {
      throw new ProblemError(
        401,
        "로그인 정보가 만료되었어요. 카카오 로그인을 다시 해 주세요.",
        KAKAO_ERROR.SESSION_MISSING,
      );
    }
    clearKakaoCookie(c, "session");
    return c.json({ session: issued } satisfies z.output<
      typeof kakaoSessionResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
