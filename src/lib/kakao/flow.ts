// 카카오로 떠나기 전에 돌아올 곳을 기억하고, 콜백이 보낸 결과 화면(/login/kakao)이 어디로 갈지 정한다.
// 표는 CONTRACT.md 4절 "Web landing behavior by result" 다.

import {
  KAKAO_INTENT,
  KAKAO_RESULT,
  type kakaoIntentSchema,
  type kakaoResultSchema,
} from "@winning/shared/auth/kakao.js";
import type { z } from "zod";
import { site } from "@/config/site";
import { computeIsUnder14 } from "@/context/SignupContext";
import { KAKAO_COPY, kakaoLinkedToOther } from "@/lib/kakao/copy";
import { safeRedirect } from "@/lib/safeRedirect";

type KakaoIntent = z.output<typeof kakaoIntentSchema>;
type KakaoResult = z.output<typeof kakaoResultSchema>;
type KakaoNotice = "cancelled" | "error" | "email_unverified";

/** 출발 화면이 남기는 값. origin 은 실패, 취소 때 돌아갈 경로, redirect 는 로그인 뒤 갈 곳. */
interface KakaoReturn {
  origin: string;
  redirect: string | null;
}

type KakaoLanding =
  | { kind: "session"; to: string; toast: string | null }
  | { kind: "signup" }
  | {
      kind: "go";
      to: string;
      notice: KakaoNotice | null;
      toast: { tone: "success" | "error"; text: string } | null;
    };

const RETURN_KEY = "kakao-return";
const MYPAGE_PROFILE_PATH = "/mypage?tab=profile";

const DEFAULT_ORIGIN: Record<KakaoIntent, string> = {
  signup: "/signup",
  login: "/login",
  link: MYPAGE_PROFILE_PATH,
};

export function rememberKakaoReturn(value: KakaoReturn) {
  try {
    window.sessionStorage.setItem(RETURN_KEY, JSON.stringify(value));
  } catch {
    // 저장소가 막혀 있으면 기본 화면으로 돌아온다.
  }
}

/** 기억한 값을 꺼내고 지운다. 없거나 읽을 수 없으면 null. */
export function takeKakaoReturn(): KakaoReturn | null {
  try {
    const raw = window.sessionStorage.getItem(RETURN_KEY);
    window.sessionStorage.removeItem(RETURN_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      "origin" in parsed &&
      typeof parsed.origin === "string"
    ) {
      const redirect =
        "redirect" in parsed && typeof parsed.redirect === "string"
          ? parsed.redirect
          : null;
      return { origin: parsed.origin, redirect };
    }
    return null;
  } catch {
    return null;
  }
}

function linkLanding(result: KakaoResult): KakaoLanding {
  const go = (tone: "success" | "error", text: string): KakaoLanding => ({
    kind: "go",
    to: MYPAGE_PROFILE_PATH,
    notice: null,
    toast: { tone, text },
  });
  if (result === KAKAO_RESULT.LINKED) return go("success", KAKAO_COPY.linked);
  if (result === KAKAO_RESULT.LINKED_TO_OTHER)
    return go("error", kakaoLinkedToOther());
  if (result === KAKAO_RESULT.ALREADY_LINKED)
    return go("error", KAKAO_COPY.otherKakaoLinked);
  if (result === KAKAO_RESULT.CANCELLED)
    return go("error", KAKAO_COPY.cancelled);
  return go("error", KAKAO_COPY.failed);
}

/** 결과와 출발 intent 로 다음 동작을 정한다. 실패 원인은 나누어 보이지 않는다. */
export function decideKakaoLanding(
  result: KakaoResult,
  intent: KakaoIntent,
  saved: KakaoReturn | null,
): KakaoLanding {
  if (intent === KAKAO_INTENT.LINK) return linkLanding(result);

  const origin = saved?.origin ?? DEFAULT_ORIGIN[intent];
  const back = (notice: KakaoNotice): KakaoLanding => ({
    kind: "go",
    to: origin,
    notice,
    toast: null,
  });

  switch (result) {
    case KAKAO_RESULT.SESSION:
      return intent === KAKAO_INTENT.SIGNUP
        ? { kind: "session", to: "/", toast: KAKAO_COPY.alreadySignedUp }
        : {
            kind: "session",
            to: safeRedirect(saved?.redirect ?? null),
            toast: null,
          };
    case KAKAO_RESULT.LINK_REQUIRED:
      return { kind: "go", to: "/login/kakao/link", notice: null, toast: null };
    case KAKAO_RESULT.SIGNUP:
      return { kind: "signup" };
    case KAKAO_RESULT.EMAIL_UNVERIFIED:
      return back("email_unverified");
    case KAKAO_RESULT.CANCELLED:
      return back("cancelled");
    default:
      return back("error");
  }
}

/**
 * 카카오로 돌아온 가입이 갈 다음 화면. 위닝 학생은 카카오 생년월일로 생년월일 화면을 건너뛴다.
 * 만 14세 미만은 보호자 인증으로 가고, 14세 미만 가입이 닫힌 배포면 생년월일 화면이 안내한다.
 * birthDate8 은 YYYYMMDD 이고 없으면 빈 문자열이다.
 */
export function kakaoSignupPath(
  memberType: "student" | "parent",
  birthDate8: string,
) {
  if (memberType === "parent") return "/signup/parent";
  if (site.features.schoolSignup) return "/signup/student";

  const isUnder14 = computeIsUnder14(birthDate8);
  if (isUnder14 === null) return "/signup/student/birth";
  if (!isUnder14) return "/signup/student";
  return import.meta.env.VITE_UNDER14_SIGNUP_ENABLED === "true"
    ? "/signup/student/under14/verify"
    : "/signup/student/birth";
}
