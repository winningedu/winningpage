// 학부모 연결 계약. POST /api/mypage/parent-link(학부모가 연결코드로 자녀 연결), DELETE /api/mypage/parent-link/:linkId(연결 해제)의
// 요청, 응답 스키마와 problem code. 코드 값은 request_parent_link, revoke_parent_link 가 raise 하는 사유 문자열 그대로다.

import { z } from "zod";
import { uuidId } from "#shared/http/params.js";

export const PARENT_LINK_ERROR = {
  NOT_A_PARENT: "not_a_parent",
  INVALID_CODE_FORMAT: "invalid_code_format",
  LINK_CODE_NOT_FOUND: "link_code_not_found",
  CANNOT_LINK_SELF: "cannot_link_self",
  STUDENT_ALREADY_LINKED: "student_already_linked",
  LINK_ALREADY_REQUESTED: "link_already_requested",
  LINK_NOT_FOUND: "link_not_found",
  LINK_NOT_ACTIVE: "link_not_active",
} as const;

/** 코드 형식은 RPC 가 판정한다(invalid_code_format). */
export const requestParentLinkBody = z.object({ code: z.string() });

export const requestParentLinkResponse = z.looseObject({
  link_id: z.string(),
  status: z.string(),
  student_name: z.string(),
});

export const revokeParentLinkParams = z.object({ linkId: uuidId });

export const revokeParentLinkResponse = z.looseObject({
  link_id: z.string(),
  status: z.literal("revoked"),
});
