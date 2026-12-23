// 가입 화면들이 서버와 주고받는 호출 모음. 요청, 응답 계약은 packages/shared/signup/*.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { signupWelcomeResponseSchema } from "@winning/shared/account/signup-welcome.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  type CompleteProfileBody,
  completeProfileResponseSchema,
  SIGNUP_PROFILE_ERROR,
} from "@winning/shared/signup/complete-profile.js";
import { profileStatusResponseSchema } from "@winning/shared/signup/profile-status.js";
import { ApiError, api } from "@/lib/http/client";
import { kakaoSignupExit, signUpWithKakao } from "@/lib/kakao/api";

/**
 * 가입 완료 결과. rejected 의 message 는 화면이 문구를 고를 때 부분 문자열로 찾는 값이다
 * (RPC 가 raise 한 문구 그대로, 로그인 세션이 없으면 not_authenticated).
 */
type CompleteProfileOutcome =
  | { kind: "done"; linkCode: string | null }
  | { kind: "rejected"; message: string }
  | { kind: "unreadable"; message: string };

/** 카카오 가입 결과. kakao 는 카카오 쪽 사정으로 가입 폼을 떠나야 한다(kakaoSignupExit). */
type KakaoProfileOutcome =
  | CompleteProfileOutcome
  | {
      kind: "kakao";
      exit: NonNullable<ReturnType<typeof kakaoSignupExit>>;
    };

/**
 * 이메일 인증을 마친 본인 계정이 이미 가입을 끝냈는지(email 과 member_type 이 모두 있는지) 읽는다.
 * 인증 직후 한 번 부르는 확인이라 매번 새로 읽는다. 읽기에 실패해도 막지 않고 가입 전으로 본다
 * (저장 시점에 서버가 다시 판정한다).
 */
export function useProfileRegistered() {
  const queryClient = useQueryClient();
  return async function isProfileRegistered(): Promise<boolean> {
    try {
      const profile = await queryClient.fetchQuery({
        queryKey: ["signup", "profile-status"],
        queryFn: ({ signal }) =>
          api
            .get("signup/profile-status", { signal })
            .json(profileStatusResponseSchema),
        staleTime: 0,
      });
      return Boolean(profile.email && profile.memberType);
    } catch {
      return false;
    }
  };
}

async function completeSignupProfile(
  body: CompleteProfileBody,
): Promise<CompleteProfileOutcome> {
  try {
    const done = await api
      .post("signup/complete-profile", { json: body })
      .json(completeProfileResponseSchema);
    return { kind: "done", linkCode: done.linkCode };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.code === SIGNUP_PROFILE_ERROR.RESULT_UNREADABLE) {
      return { kind: "unreadable", message: error.detail };
    }
    if (error.code === PROBLEM_CODE.UNAUTHENTICATED) {
      return { kind: "rejected", message: "not_authenticated" };
    }
    return { kind: "rejected", message: error.detail };
  }
}

export function useCompleteSignupProfile() {
  return useMutation({ mutationFn: completeSignupProfile });
}

// 카카오 가입은 같은 본문을 POST /api/auth/kakao/signup 으로 보내 계정 생성, 카카오 연결, 프로필 저장을 한 번에 하고
// 세션을 받는다. 거절 문구는 서버가 기존 가입과 같은 detail 로 준다.
async function completeKakaoProfile(
  body: CompleteProfileBody,
): Promise<KakaoProfileOutcome> {
  try {
    const done = await signUpWithKakao({ kind: "profile", profile: body });
    return { kind: "done", linkCode: done.linkCode };
  } catch (error) {
    const exit = kakaoSignupExit(error);
    if (exit) return { kind: "kakao", exit };
    if (!(error instanceof ApiError)) throw error;
    if (error.code === SIGNUP_PROFILE_ERROR.RESULT_UNREADABLE) {
      return { kind: "unreadable", message: error.detail };
    }
    return { kind: "rejected", message: error.detail };
  }
}

export function useKakaoCompleteProfile() {
  return useMutation({ mutationFn: completeKakaoProfile });
}

/**
 * 학부모 가입 직후 축하 쿠폰과 안내 알림톡을 요청한다. 기다리지 않고 실패도 화면에 올리지 않는다.
 * 컴포넌트가 이동으로 사라져도 실패는 남도록 오류 처리는 훅 옵션에 둔다.
 */
export function useSignupWelcome() {
  return useMutation({
    mutationFn: () =>
      api.post("signup-welcome").json(signupWelcomeResponseSchema),
    onError: (error) => console.error("가입 축하 알림톡 요청 실패:", error),
  });
}
