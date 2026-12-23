// GET|POST /api/nice-identity-callback 계약. NICE 표준창이 사용자를 돌려보내는 페이지라 JSON API 가 아니다.
// 응답은 결과를 부모 창에 postMessage 하는 HTML 이고, 그 payload 모양이 이 파일의 계약이다.
// NICE 쪽 모양(리다이렉트 방식, HTML)은 바깥 쪽이 정한 것이라 problem 으로 바꾸지 않는다.

import { z } from "zod";

/** 부모 창 postMessage 의 type. 같은 오리진 메시지만 받는다. */
export const NICE_IDENTITY_MESSAGE_TYPE = "nice-identity";

/** postMessage 가 유실될 때를 대비해 콜백이 한 번 더 남겨 두는 localStorage 키. */
export const NICE_IDENTITY_STORAGE_KEY = "winning:nice-identity";

/** 실패 payload 의 reason. 브라우저가 이 값으로 안내 문구를 고른다. */
export const NICE_CALLBACK_REASON = {
  INVALID_REQUEST: "invalid_request",
  CANCELED: "canceled",
  UNKNOWN_REQUEST: "unknown_request",
  ALREADY_PROCESSED: "already_processed",
  SERVER_ERROR: "server_error",
  TIMEOUT: "timeout",
  INVALID_SIGNATURE: "invalid_signature",
  INVALID_RESULT: "invalid_result",
  VENDOR_UNAVAILABLE: "vendor_unavailable",
  GUARDIAN_AGE: "guardian_age",
  SERVER_MISCONFIGURED: "server_misconfigured",
} as const;

/** 쿼리(method_type GET)나 본문(POST)으로 오는 값. 설정이 바뀌어도 깨지지 않게 둘 다 읽는다. */
export const niceCallbackInputSchema = z.object({
  rid: z.string().optional(),
  web_transaction_id: z.string().optional(),
});

/** 콜백이 부모 창에 보내는 결과. 값은 전부 문자열로 간다(age 만 숫자일 수 있다). */
export const niceCallbackPayloadSchema = z.object({
  type: z.string().optional(),
  ok: z.boolean().optional(),
  verify: z.string().optional(),
  rid: z.string().optional(),
  is_under14: z.string().optional(),
  age: z.union([z.string(), z.number()]).nullish(),
  reason: z.string().optional(),
  /** 법정대리인(학부모) 휴대폰 번호 프리필용. 숫자만 남긴 원문이고 없으면 빈 문자열이다. */
  mobile: z.string().optional(),
});

/** localStorage 에 남기는 보조 채널 값. at 은 남긴 시각(ms)이다. */
export const niceCallbackStoredSchema = z.object({
  at: z.number(),
  payload: niceCallbackPayloadSchema,
});
