// POST /api/nice-identity-result 계약. 가입 전 법정대리인 본인확인(흐름 B)에서 콜백 결과를 놓쳤을 때 requestId 로 mobile 을 다시 조회한다.

import { z } from "zod";

/** generateRequestNo() 는 24자 고정이지만 형식이 바뀌어도 깨지지 않게 넉넉히 잡는다(빈 값, 비상식적으로 긴 값만 막는다). */
export const MAX_REQUEST_ID_LENGTH = 128;

export const NICE_IDENTITY_RESULT_MESSAGE = {
  INVALID_REQUEST: "요청 형식이 올바르지 않습니다.",
  NOT_FOUND: "본인확인 정보를 찾을 수 없습니다.",
} as const;

export const NICE_IDENTITY_RESULT_CODE = {
  NOT_FOUND: "not_found",
} as const;

export const niceIdentityResultRequestSchema = z.object({
  requestId: z
    .string(NICE_IDENTITY_RESULT_MESSAGE.INVALID_REQUEST)
    .trim()
    .min(1, NICE_IDENTITY_RESULT_MESSAGE.INVALID_REQUEST)
    .max(MAX_REQUEST_ID_LENGTH, NICE_IDENTITY_RESULT_MESSAGE.INVALID_REQUEST),
});

/** 숫자만 남긴 휴대폰 번호. 값이 없으면 빈 문자열. */
export const niceIdentityResultResponseSchema = z.object({
  mobile: z.string(),
});
