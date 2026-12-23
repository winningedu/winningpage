// POST /api/mypage/parent-link, DELETE /api/mypage/parent-link/:linkId
// Authorization: Bearer <access_token>
//
// 학부모 연결. 계약은 packages/shared/mypage/parent-link.ts 다. 둘 다 auth.uid() 로 본인을 정하는 SECURITY DEFINER 함수라
// service_role 이 아니라 호출자 토큰의 클라이언트로 불러 함수 자신의 판정이 그대로 적용되게 한다. code 는 RPC 가 raise 한 사유 문자열 그대로다.
//   POST   request_parent_link: 학부모만, 코드로 학생을 찾아 바로 approved 연결을 만든다. 형식, 자기 자신, 이미 연결된 학생, 중복 요청, QA 보호를 거른다.
//   DELETE revoke_parent_link: 본인이 학생이거나 학부모인 pending, approved 연결만 revoked 로 바꾼다(행은 지우지 않는다). 남의 연결은 link_not_found.
//
//   POST   200 { link_id, status, student_name }   400 invalid_code_format, cannot_link_self   401   403 not_a_parent, QA_ACCOUNT_RESTRICTED
//          404 link_code_not_found   409 student_already_linked, link_already_requested   500
//   DELETE 200 { link_id, status }   400 VALIDATION_FAILED   401   404 link_not_found   409 link_not_active   500

import {
  PARENT_LINK_ERROR,
  requestParentLinkBody,
  type requestParentLinkResponse,
  revokeParentLinkParams,
  type revokeParentLinkResponse,
} from "@winning/shared/mypage/parent-link.js";
import { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import {
  methodNotAllowed,
  ProblemError,
  qaBlocked,
} from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  QA_ACCOUNT_MESSAGE,
  QA_ACCOUNT_RESTRICTED_CODE,
} from "#api/_lib/qaAccount.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "학부모 연결을 처리하지 못했습니다.",
  logLabel: "mypage/parent-link",
  headers: { "Cache-Control": "no-store" },
});

// RPC 가 던지는 사유 문자열과 상태, 안내 문구. 문구는 화면이 code 로 따로 고르므로 서버는 사유를 그대로 싣는다.
const REQUEST_REASONS: [reason: string, status: number][] = [
  [PARENT_LINK_ERROR.NOT_A_PARENT, 403],
  [PARENT_LINK_ERROR.INVALID_CODE_FORMAT, 400],
  [PARENT_LINK_ERROR.LINK_CODE_NOT_FOUND, 404],
  [PARENT_LINK_ERROR.CANNOT_LINK_SELF, 400],
  [PARENT_LINK_ERROR.STUDENT_ALREADY_LINKED, 409],
  [PARENT_LINK_ERROR.LINK_ALREADY_REQUESTED, 409],
];
const REVOKE_REASONS: [reason: string, status: number][] = [
  [PARENT_LINK_ERROR.LINK_NOT_FOUND, 404],
  [PARENT_LINK_ERROR.LINK_NOT_ACTIVE, 409],
];

function reasonError(
  error: Error,
  reasons: [reason: string, status: number][],
): Error {
  if (error.message.includes(QA_ACCOUNT_MESSAGE)) {
    return qaBlocked(QA_ACCOUNT_RESTRICTED_CODE);
  }
  const hit = reasons.find(([reason]) => error.message.includes(reason));
  // 모르는 오류의 원문(내부 사정)은 응답에 싣지 않는다. onError 가 로그만 남기고 500 으로 바꾼다.
  if (!hit) return error;
  return new ProblemError(hit[1], hit[0], hit[0]);
}

// RPC 가 jsonb { ok, link_id, status, student_name } 를 준다.
const requested = z.looseObject({
  link_id: z.string(),
  status: z.string(),
  student_name: z.string().nullable(),
});

export const parentLink = userFactory
  .createApp()
  .post("/", guard, validate("json", requestParentLinkBody), async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "request_parent_link",
      { p_code: c.req.valid("json").code },
    );
    if (error) throw reasonError(error, REQUEST_REASONS);
    const result = requested.safeParse(data);
    if (!result.success) {
      throw new Error("request_parent_link 결과를 읽을 수 없습니다.");
    }
    return c.json({
      link_id: result.data.link_id,
      status: result.data.status,
      student_name: result.data.student_name ?? "",
    } satisfies z.output<typeof requestParentLinkResponse>);
  })
  .all("/", methodNotAllowed("POST"))
  .delete(
    "/:linkId",
    guard,
    validate("param", revokeParentLinkParams),
    async (c) => {
      const { linkId } = c.req.valid("param");
      const { error } = await createSupabaseUserClient(c.var.token).rpc(
        "revoke_parent_link",
        { p_link_id: linkId },
      );
      if (error) throw reasonError(error, REVOKE_REASONS);
      return c.json({
        link_id: linkId,
        status: "revoked",
      } satisfies z.output<typeof revokeParentLinkResponse>);
    },
  )
  .all("/:linkId", methodNotAllowed("DELETE"));
