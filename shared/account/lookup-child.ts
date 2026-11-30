// 학부모 자녀 미리보기 계약. POST /api/lookup-child 의 요청, 응답 스키마와 problem code.
// 코드 값은 옛 okDetail 의 reason 문자열 그대로다. QA 계정 차단은 QA_ACCOUNT_RESTRICTED(공통 QA 차단 코드)다.
// 요청의 code 는 어떤 값이든 받는다. 형식 검사는 로그인과 회원유형을 확인한 뒤에 하려고(코드 규칙을 떠보지 못하게) 핸들러가 한다.

import { z } from "zod";

export const LOOKUP_CHILD_CODE = {
  NOT_AUTHENTICATED: "not_authenticated",
  NOT_A_PARENT: "not_a_parent",
  INVALID_CODE_FORMAT: "invalid_code_format",
  TOO_MANY_FAILED_LOOKUPS: "too_many_failed_lookups",
  TOO_MANY_LOOKUPS: "too_many_lookups",
  LINK_CODE_NOT_FOUND: "link_code_not_found",
  UNKNOWN: "unknown",
} as const;

export const lookupChildBody = z.object({ code: z.unknown().optional() });

export const lookupChildResponse = z.looseObject({
  child: z.looseObject({
    name: z.string(),
    school: z.string(),
    school_type: z.string(),
    // profiles 에 학년 컬럼이 아직 없어 항상 null 이다.
    grade: z.null(),
  }),
  already_linked: z.boolean(),
});
