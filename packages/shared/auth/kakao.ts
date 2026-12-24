// 카카오 로그인 계약. /api/auth/kakao/* 의 요청, 응답 스키마와 결과, 실패 코드.
// 카카오 OAuth 는 우리 서버가 처리한다(Supabase 카카오 provider 는 쓰지 않는다). 카카오 회원번호와 계정 연결의 정본은 kakao_links 다.
// 카카오에서 받은 정보는 가입 제출 전까지 DB 에 저장하지 않고 암호화한 HttpOnly 쿠키에만 둔다(개인정보 보호법 제22조의2).

import { z } from "zod";
import { loginBody } from "#shared/auth/login.js";
import { completeProfileBody } from "#shared/signup/complete-profile.js";
import { schoolStudentBody } from "#shared/signup/school-student.js";

/** 카카오로 출발한 곳. 콜백이 결과 화면 주소에 그대로 돌려준다. */
export const KAKAO_INTENT = {
  /** 가입 방법 선택 화면. */
  SIGNUP: "signup",
  /** 로그인 화면. */
  LOGIN: "login",
  /** 마이페이지 [연결하기]. 로그인한 본인 토큰이 있어야 한다. */
  LINK: "link",
} as const;

export const kakaoIntentSchema = z.enum([
  KAKAO_INTENT.SIGNUP,
  KAKAO_INTENT.LOGIN,
  KAKAO_INTENT.LINK,
]);

/** POST /api/auth/kakao/start. intent 가 link 면 Authorization 이 필요하다. */
export const kakaoStartBody = z.object({ intent: kakaoIntentSchema });

export const kakaoStartResponseSchema = z.looseObject({
  authorizeUrl: z.string(),
});

/** 콜백이 브라우저를 보내는 결과 화면 /login/kakao?result=<값>&intent=<값> 의 result. */
export const KAKAO_RESULT = {
  /** 연결된 회원이다. POST /api/auth/kakao/session 으로 세션을 받는다. */
  SESSION: "session",
  /** 연결된 회원은 없고 카카오 이메일로 가입을 마친 회원이 있다. /login/kakao/link 에서 비밀번호를 한 번 받는다. */
  LINK_REQUIRED: "link_required",
  /** 새 가입이다. GET /api/auth/kakao/pending 으로 미리 채울 값을 받는다. */
  SIGNUP: "signup",
  /** 마이페이지 연결을 마쳤다. */
  LINKED: "linked",
  /** 이 카카오 계정은 다른 회원에게 연결되어 있다(link). */
  LINKED_TO_OTHER: "linked_to_other",
  /** 이 회원에게 이미 다른 카카오 계정이 연결되어 있다(link). */
  ALREADY_LINKED: "already_linked",
  /** 연결된 회원이 없고 카카오 이메일이 없거나 인증, 유효하지 않다. 아무것도 저장하지 않았다. */
  EMAIL_UNVERIFIED: "email_unverified",
  /** 카카오 동의 화면에서 취소했다(error=access_denied). */
  CANCELLED: "cancelled",
  /** 그 밖의 실패. 원인은 화면에 나누어 보이지 않는다. */
  ERROR: "error",
} as const;

export const kakaoResultSchema = z.enum([
  KAKAO_RESULT.SESSION,
  KAKAO_RESULT.LINK_REQUIRED,
  KAKAO_RESULT.SIGNUP,
  KAKAO_RESULT.LINKED,
  KAKAO_RESULT.LINKED_TO_OTHER,
  KAKAO_RESULT.ALREADY_LINKED,
  KAKAO_RESULT.EMAIL_UNVERIFIED,
  KAKAO_RESULT.CANCELLED,
  KAKAO_RESULT.ERROR,
]);

export const kakaoSessionSchema = z.looseObject({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_at: z.number(),
});

/** POST /api/auth/kakao/session. 콜백이 남긴 세션 교환 쿠키(60초, 한 번)를 세션으로 바꾼다. */
export const kakaoSessionResponseSchema = z.looseObject({
  session: kakaoSessionSchema,
});

export const KAKAO_PENDING_MODE = {
  /** 새 가입. */
  SIGNUP: "signup",
  /** 같은 이메일 회원에게 비밀번호 한 번으로 연결. */
  LINK: "link",
} as const;

/** GET /api/auth/kakao/pending. 임시 보관 쿠키(30분)의 값. link 모드는 email 말고 모두 null 이다. */
export const kakaoPendingResponseSchema = z.looseObject({
  mode: z.enum([KAKAO_PENDING_MODE.SIGNUP, KAKAO_PENDING_MODE.LINK]),
  email: z.string(),
  name: z.string().nullable(),
  /** 숫자만(01012345678). 카카오 번호가 없거나 +82 휴대폰 번호가 아니면 null 이고, 그때는 문자 인증을 그대로 받는다. */
  phone: z.string().nullable(),
  /** YYYY-MM-DD. 출생 연도나 생일이 없거나 음력이면 null 이다. */
  birthDate: z.string().nullable(),
  /** 선택 동의라 없을 수 있다. */
  gender: z.enum(["male", "female"]).nullable(),
});

/**
 * POST /api/auth/kakao/signup. 가입 폼의 기존 바디를 그대로 싣는다.
 * 서버는 email, username 을 카카오 이메일로, phone 을 카카오 번호(있을 때)로 덮어쓴다.
 */
export const kakaoSignupBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("profile"), profile: completeProfileBody }),
  z.object({ kind: z.literal("school-student"), student: schoolStudentBody }),
]);

export const kakaoSignupResponseSchema = z.looseObject({
  session: kakaoSessionSchema,
  linkCode: z.string().nullable(),
  /** school-student 만 채운다. profile 은 null. */
  tenantName: z.string().nullable(),
});

/** POST /api/auth/kakao/link-login. 아이디는 임시 보관 쿠키의 카카오 이메일이라 받지 않는다. */
export const kakaoLinkLoginBody = z.object({
  password: loginBody.shape.password,
});

export const kakaoLinkLoginResponseSchema = z.looseObject({
  session: kakaoSessionSchema,
  /** false 면 그 계정에 이미 다른 카카오가 연결되어 있어 로그인만 했다. */
  linked: z.boolean(),
});

/** GET /api/auth/kakao/status (로그인 필요). */
export const kakaoStatusResponseSchema = z.looseObject({
  linked: z.boolean(),
  /** false 면 카카오로만 로그인하는 계정이다. 비밀번호, 이메일 변경과 연결 해제를 막는다. */
  hasPassword: z.boolean(),
});

/** 실패 응답(problem)의 code. 로그인 실패는 packages/shared/auth/login.ts 의 LOGIN_ERROR 를 그대로 쓴다. */
export const KAKAO_ERROR = {
  /** 401. 임시 보관 쿠키가 없거나 만료됐다. 카카오부터 다시 한다. */
  PENDING_MISSING: "KAKAO_PENDING_MISSING",
  /** 409. 임시 보관의 mode 가 이 요청과 다르다. */
  PENDING_MODE_MISMATCH: "KAKAO_PENDING_MODE_MISMATCH",
  /** 409. 그사이 같은 카카오나 같은 이메일로 가입이 끝났다. 카카오 로그인으로 다시 한다. */
  ALREADY_SIGNED_UP: "KAKAO_ALREADY_SIGNED_UP",
  /** 401. 세션 교환 쿠키가 없거나 만료됐다. */
  SESSION_MISSING: "KAKAO_SESSION_MISSING",
  /** 404. 연결된 카카오가 없다. */
  NOT_LINKED: "KAKAO_NOT_LINKED",
  /** 409. 비밀번호가 없는 계정이라 해제하면 로그인 수단이 없다. */
  UNLINK_NEEDS_PASSWORD: "KAKAO_UNLINK_NEEDS_PASSWORD",
  /** 403. 선생님 계정은 카카오 대상이 아니다. */
  TEACHER_NOT_ALLOWED: "KAKAO_TEACHER_NOT_ALLOWED",
} as const;
