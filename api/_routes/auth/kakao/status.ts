// GET /api/auth/kakao/status
// Authorization: Bearer <access_token>
//
// 마이페이지 카카오 연결 칸. 연결 여부는 kakao_links, 비밀번호 유무는 fn_user_has_password 로 읽는다.
//
//   200 { linked, hasPassword }
//   401 UNAUTHENTICATED

import type { z } from "zod";
import type { kakaoStatusResponseSchema } from "../../../../shared/auth/kakao.js";
import { allInOrder } from "../../../../src/lib/concurrency/allInOrder.js";
import {
  findKakaoIdByUser,
  hasPassword,
} from "../../../_lib/auth/kakao/links.js";
import { userFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { user } from "../../../_lib/hono/user.js";

const guard = user({
  unhandledMessage:
    "카카오 연결 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  logLabel: "[auth/kakao/status]",
  headers: { "Cache-Control": "no-store" },
});

export const status = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const [kakaoId, withPassword] = await allInOrder(
      findKakaoIdByUser(db, me.id),
      hasPassword(db, me.id),
    );
    return c.json({
      linked: kakaoId !== null,
      hasPassword: withPassword,
    } satisfies z.output<typeof kakaoStatusResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
