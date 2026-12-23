// 휴대폰 인증번호 발송 계약. POST /api/send-phone-code 의 요청, 응답 스키마와 오류 code.
// 오류는 problem 이고 code 는 브라우저가 비교하는 값이다(apps/web/src/lib/phoneVerification.ts).

import { z } from "zod";

/** 발송 목적. 서버가 모르는 값은 signup 으로 본다. */
export const SEND_PHONE_CODE_PURPOSES = [
  "signup",
  "parent_signup",
  "phone_change",
  "mentor_apply",
  // 아이디(이메일) 찾기(QA 지시 2026-08-21), /api/find-account-by-phone이
  // 이 purpose로 인증된 요청만 받는다. 계정이 '있어야' 정상 시나리오라
  // SIGNUP_PURPOSES에는 넣지 않는다(중복 번호 차단 대상 아님).
  "find_account",
  // 비밀번호 찾기의 휴대폰 인증 경로(QA 시트 147 209행, 2026-09-02) ,
  // /api/reset-password-by-phone이 이 purpose로 인증된 요청만 받는다.
  // find_account와 같은 이유로 SIGNUP_PURPOSES에 넣지 않는다.
  "reset_password",
  // 학생이 본인 명의 휴대폰이 없어 학부모 번호를 profiles.guardian_phone에
  // 저장하는 가입 경로(2026-09-03), 학부모 번호도 SMS 인증한다. 학부모 본인은
  // 이미 다른 계정으로 가입돼 있을 수 있는 게 정상 시나리오라 SIGNUP_PURPOSES에는
  // 넣지 않는다(phone_taken 중복 차단 대상이 아니다, find_account/reset_password와
  // 같은 이유).
  "guardian_signup",
  // 마이페이지에서 학부모 번호(guardian_phone)를 바꾸는 경로(2026-09-03) ,
  // phone_change와 동일하게 로그인한 본인의 기존 학부모 번호가 자기 자신과
  // 중복으로 잡힐 수 있어 SIGNUP_PURPOSES에 넣지 않는다.
  "guardian_change",
] as const;

export const sendPhoneCodePurposeSchema = z.enum(SEND_PHONE_CODE_PURPOSES);

export const sendPhoneCodeBody = z.object({
  phone: z.string(),
  purpose: z.string().optional(),
  // 스쿨멘토 가입에서만 쓴다. 위닝은 보내도 무시한다.
  tenant_code: z.string().optional(),
  catch_all: z.boolean().optional(),
});

export const sendPhoneCodeResponseSchema = z.looseObject({
  expires_in: z.number(),
  cooldown: z.number(),
  dry_run: z.boolean(),
  channel: z.enum(["sms", "alimtalk"]),
});

export const SEND_PHONE_CODE_ERROR = {
  INVALID_PHONE: "invalid_phone",
  CLIENT_IP_MISSING: "client_ip_missing",
  TENANT_NOT_FOUND: "tenant_not_found",
  TENANT_CODE_ATTEMPTS_EXCEEDED: "tenant_code_attempts_exceeded",
  PHONE_TAKEN: "phone_taken",
  SEND_FAILED: "send_failed",
  STORE_FAILED: "store_failed",
  SERVER_MISCONFIGURED: "server_misconfigured",
  UNKNOWN: "unknown",
} as const;

/** 한도 429 오류가 싣는 확장 멤버. */
export const sendLimitExtraSchema = z.looseObject({
  retry_after: z.number(),
});
