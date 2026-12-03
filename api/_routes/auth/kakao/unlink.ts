// POST /api/auth/kakao/unlink
// Authorization: Bearer <access_token>
//
// 마이페이지 카카오 연결 해제. 연결 행이 정본이라 먼저 지우고, 카카오 쪽 끊기는 그 뒤에 해 보고(실패는 로그만), 해제 알림톡을 보낸다.
// 비밀번호가 없는 계정(카카오로 가입)은 해제하면 로그인 수단이 없어 막는다.
//
//   204
//   401 UNAUTHENTICATED, 404 KAKAO_NOT_LINKED, 409 KAKAO_UNLINK_NEEDS_PASSWORD

import { KAKAO_ERROR } from "../../../../shared/auth/kakao.js";
import { auditKakaoLink } from "../../../_lib/auth/kakao/audit.js";
import { unlinkKakaoUserBestEffort } from "../../../_lib/auth/kakao/client.js";
import {
  deleteLinkByUser,
  findKakaoIdByUser,
  hasPassword,
} from "../../../_lib/auth/kakao/links.js";
import { notifyKakaoLink } from "../../../_lib/auth/kakao/notify.js";
import { userFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { user } from "../../../_lib/hono/user.js";

const LOG_LABEL = "[auth/kakao/unlink]";

const guard = user({
  unhandledMessage: "연결 해제에 실패했어요. 잠시 후 다시 시도해 주세요.",
  logLabel: LOG_LABEL,
  headers: { "Cache-Control": "no-store" },
});

export const unlink = userFactory
  .createApp()
  .post("/", guard, async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const kakaoId = await findKakaoIdByUser(db, me.id);
    if (kakaoId === null) {
      throw new ProblemError(
        404,
        "연결된 카카오 계정이 없어요.",
        KAKAO_ERROR.NOT_LINKED,
      );
    }
    if (!(await hasPassword(db, me.id))) {
      throw new ProblemError(
        409,
        "비밀번호를 먼저 설정해야 카카오 연결을 해제할 수 있어요.",
        KAKAO_ERROR.UNLINK_NEEDS_PASSWORD,
      );
    }
    await deleteLinkByUser(db, me.id);
    const kakaoSide = await unlinkKakaoUserBestEffort(kakaoId, LOG_LABEL);
    auditKakaoLink({
      event: "unlink",
      source: "mypage",
      userId: me.id,
      kakaoId,
      outcome: kakaoSide ? "unlinked" : "unlinked_local_only",
    });
    await notifyKakaoLink(db, me.id, "kakaoUnlinked", new Date());
    return c.body(null, 204);
  })
  .all("/", methodNotAllowed("POST"));
