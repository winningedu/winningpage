// GET, DELETE /api/auth/kakao/pending
//
// 카카오에서 받아 임시 보관 쿠키(30분)에 둔 값. GET 은 가입 화면이 미리 채울 값을 주고(카카오 회원번호는 서버만 쓴다),
// DELETE 는 가입을 그만둘 때 쿠키를 지운다.
//
//   GET 200 { mode, email, name, phone, birthDate, gender }, 401 KAKAO_PENDING_MISSING
//   DELETE 204

import type { z } from "zod";
import {
  KAKAO_ERROR,
  type kakaoPendingResponseSchema,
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
  logLabel: "[auth/kakao/pending]",
  headers: { "Cache-Control": "no-store" },
});

export const pending = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const saved = readKakaoCookie(c, "pending");
    if (!saved) {
      throw new ProblemError(
        401,
        "카카오 정보가 만료되었어요. 카카오 로그인을 다시 해 주세요.",
        KAKAO_ERROR.PENDING_MISSING,
      );
    }
    return c.json({
      mode: saved.mode,
      email: saved.email,
      name: saved.name,
      phone: saved.phone,
      birthDate: saved.birthDate,
      gender: saved.gender,
    } satisfies z.output<typeof kakaoPendingResponseSchema>);
  })
  .delete("/", guard, (c) => {
    clearKakaoCookie(c, "pending");
    return c.body(null, 204);
  })
  .all("/", methodNotAllowed("GET", "DELETE"));
