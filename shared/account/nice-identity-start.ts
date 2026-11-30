// POST /api/nice-identity-start 계약. NICE 통합인증 표준창을 열 URL 을 발급받는다.
// 로그인은 선택이다. 가입 전 본인확인(만 14세 미만 법정대리인 인증)이 있어 토큰이 없어도 부른다.

import { z } from "zod";

export type NiceIdentityPurpose = (typeof NICE_IDENTITY_PURPOSES)[number];

export const NICE_IDENTITY_PURPOSES = [
  "signup",
  "under14_guardian",
  "phone_change",
] as const;

/** 본인확인은 건당 과금이다. 정상 사용이라면 몇 번이면 끝나므로 좁게 잡는다. */
export const MAX_STARTS_PER_HOUR_PER_IP = 10;

/** problem 의 code. 브라우저가 이 값으로 안내 문구를 고른다. */
export const NICE_IDENTITY_START_CODE = {
  RATE_LIMITED: "rate_limited",
  SERVER_MISCONFIGURED: "server_misconfigured",
  VENDOR_REJECTED: "vendor_rejected",
  VENDOR_UNAVAILABLE: "vendor_unavailable",
  CLIENT_IP_MISSING: "client_ip_missing",
} as const;

export const NICE_IDENTITY_START_MESSAGE = {
  RATE_LIMITED: "본인확인 요청이 많습니다. 잠시 후 다시 시도해 주세요.",
  /** IP 를 못 읽으면 IP 별 한도를 셀 수 없어 막는다. send-phone-code 와 같은 문구다. */
  CLIENT_IP_MISSING: "요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  RETRY: "본인확인을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  CONTACT:
    "본인확인을 시작하지 못했습니다. 문제가 계속되면 고객센터로 문의해 주세요.",
} as const;

/** 허용 목록에 없거나 없는 purpose 는 signup 으로 본다. */
export const niceIdentityStartRequestSchema = z.object({
  purpose: z.enum(NICE_IDENTITY_PURPOSES).catch("signup"),
});

export const niceIdentityStartResponseSchema = z.object({
  /** 프론트는 이 URL 을 window.open 으로 연다. */
  auth_url: z.string(),
  request_id: z.string(),
  expires_in: z.number(),
});
