// 가입 화면들이 서버와 주고받는 호출 모음. 요청, 응답 계약은 shared/signup/*.

import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/http/client";
import { profileStatusResponseSchema } from "../../../shared/signup/profile-status.js";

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
