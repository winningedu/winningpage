// 회원 탈퇴 계약. POST /api/delete-account 의 응답 스키마와 problem code.
// 요청 바디(탈퇴 사유)는 서버가 읽지 않는다. 대상은 토큰의 사용자 하나다.
// 코드 값은 옛 okDetail 의 reason 문자열 그대로다.

import { z } from "zod";

export const DELETE_ACCOUNT_CODE = {
  NOT_AUTHENTICATED: "not_authenticated",
  ADMIN_ACCOUNT: "admin_account",
  UNKNOWN: "unknown",
} as const;

/** deleted 는 auth 계정까지 지웠고, anonymized 는 보존 대상 때문에 계정을 남기고 로그인만 막았다. */
export const deleteAccountResponse = z.looseObject({
  mode: z.enum(["deleted", "anonymized"]),
});
