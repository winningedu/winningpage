// GET, POST /api/mypage/link-code
// Authorization: Bearer <access_token>
//
// 학생 본인의 연결코드. 계약은 packages/shared/mypage/link-code.ts 다. 둘 다 호출자 토큰의 클라이언트로 불러 본인 범위가 그대로 적용된다.
//   GET  student_link_codes 의 본인 활성 코드 1건(RLS "student_link_codes own read" 와 같은 범위). 없으면 code 가 null.
//   POST reissue_link_code RPC(학생만, 옛 코드를 닫고 새 코드를 만들며 그 코드로 온 대기 요청을 거절). 새 코드를 돌려준다.
//
//   GET  200 { code }   401   500
//   POST 200 { code }   401   403 not_a_student   500

import {
  LINK_CODE_ERROR,
  type linkCodeResponse,
  type reissueLinkCodeResponse,
} from "@winning/shared/mypage/link-code.js";
import { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "연결코드를 처리하지 못했습니다.",
  logLabel: "mypage/link-code",
  headers: { "Cache-Control": "no-store" },
});

// RPC 가 jsonb { ok, link_code, rejected_pending } 를 준다. 코드 글자만 좁혀 읽는다.
const reissued = z.looseObject({ link_code: z.string() });

export const linkCode = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token)
      .from("student_link_codes")
      .select("code")
      .eq("student_id", c.var.user.id)
      .eq("is_active", true)
      .maybeSingle();
    if (error) throw error;
    return c.json({ code: data?.code ?? null } satisfies z.output<
      typeof linkCodeResponse
    >);
  })
  .post("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "reissue_link_code",
    );
    if (error) {
      if (error.message.includes(LINK_CODE_ERROR.NOT_A_STUDENT)) {
        throw new ProblemError(
          403,
          "학생 회원만 이용할 수 있습니다.",
          LINK_CODE_ERROR.NOT_A_STUDENT,
        );
      }
      throw error;
    }
    const result = reissued.safeParse(data);
    if (!result.success) {
      throw new Error("reissue_link_code 결과를 읽을 수 없습니다.");
    }
    return c.json({ code: result.data.link_code } satisfies z.output<
      typeof reissueLinkCodeResponse
    >);
  })
  .all("/", methodNotAllowed("GET", "POST"));
