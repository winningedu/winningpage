// 가입 화면들이 서버와 주고받는 호출 모음. 요청, 응답 계약은 shared/signup/*.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/http/client";
import { signupWelcomeResponseSchema } from "../../../shared/account/signup-welcome.js";
import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import {
  type CompleteProfileBody,
  completeProfileResponseSchema,
  SIGNUP_PROFILE_ERROR,
} from "../../../shared/signup/complete-profile.js";
import { profileStatusResponseSchema } from "../../../shared/signup/profile-status.js";

/**
 * 가입 완료 결과. rejected 의 message 는 화면이 문구를 고를 때 부분 문자열로 찾는 값이다
 * (RPC 가 raise 한 문구 그대로, 로그인 세션이 없으면 not_authenticated).
 */
type CompleteProfileOutcome =
  | { kind: "done"; linkCode: string | null }
  | { kind: "rejected"; message: string }
  | { kind: "unreadable"; message: string };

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
