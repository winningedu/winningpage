// 카카오 로그인 호출 모음(/api/auth/kakao/*). 요청, 응답 계약은 packages/shared/auth/kakao.ts.
// 세션을 돌려주는 호출(세션 교환, 가입 제출, 비밀번호 한 번 로그인)은 받은 세션을 브라우저에 심은 뒤 끝난다.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  KAKAO_ERROR,
  type kakaoIntentSchema,
  kakaoLinkLoginResponseSchema,
  kakaoPendingResponseSchema,
  kakaoSessionResponseSchema,
  type kakaoSessionSchema,
  type kakaoSignupBody,
  kakaoSignupResponseSchema,
  kakaoStartResponseSchema,
  kakaoStatusResponseSchema,
} from "@winning/shared/auth/kakao.js";
import { useEffect } from "react";
import type { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import { KAKAO_COPY } from "@/lib/kakao/copy";
import { supabase } from "@/lib/supabase";

const PENDING_KEY = ["kakao", "pending"];
const STATUS_KEY = ["kakao", "status"];

async function adoptSession(session: z.output<typeof kakaoSessionSchema>) {
  const { error } = await supabase.auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  if (error) throw error;
}

/**
 * 카카오 동의 화면 주소를 받아 바로 그리로 이동한다. link 는 로그인한 본인 토큰이 실린다.
 * 이동은 훅 단위 onSuccess 에 둔다. mutate 호출 단위 콜백은 구독이 없는 순간 도착한 응답에서 빠진다.
 */
export function useKakaoStart() {
  const start = useMutation({
    mutationFn: async (intent: z.output<typeof kakaoIntentSchema>) => {
      const started = await api
        .post("auth/kakao/start", { json: { intent } })
        .json(kakaoStartResponseSchema);
      return started.authorizeUrl;
    },
    onSuccess: (authorizeUrl) => window.location.assign(authorizeUrl),
  });

  // 카카오 화면에서 뒤로 오면 bfcache 가 이동 중 상태 그대로 되살리므로 되돌린다.
  const { reset } = start;
  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) reset();
    }
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, [reset]);

  return start;
}

/** 시작 실패 문구. 네트워크가 끊긴 경우만 연결 상태 확인을 안내한다. */
export function kakaoStartFailureText(error: unknown) {
  return error instanceof ApiError && error.code === "NETWORK"
    ? KAKAO_COPY.network
    : KAKAO_COPY.failed;
}

/** 콜백이 남긴 세션 교환 쿠키를 세션으로 바꿔 심는다. */
export function useKakaoSessionExchange() {
  return useMutation({
    mutationFn: async () => {
      const exchanged = await api
        .post("auth/kakao/session")
        .json(kakaoSessionResponseSchema);
      await adoptSession(exchanged.session);
    },
  });
}

/** 임시 보관 쿠키의 값(가입 미리 채움, 연결할 이메일). 없거나 만료되면 401 KAKAO_PENDING_MISSING. */
export function useKakaoPending(enabled: boolean) {
  return useQuery({
    queryKey: PENDING_KEY,
    queryFn: ({ signal }) =>
      api
        .get("auth/kakao/pending", { signal })
        .json(kakaoPendingResponseSchema),
    enabled,
    retry: false,
  });
}

/** 임시 보관 쿠키를 버린다. */
export function useClearKakaoPending() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api.delete("auth/kakao/pending");
    },
    onSettled: () => queryClient.removeQueries({ queryKey: PENDING_KEY }),
  });
}

/** 가입을 한 요청으로 마치고 세션을 심는다. 화면마다 실패 문구가 달라 훅으로 감싸는 쪽이 오류를 읽는다. */
export async function signUpWithKakao(body: z.input<typeof kakaoSignupBody>) {
  const created = await api
    .post("auth/kakao/signup", { json: body })
    .json(kakaoSignupResponseSchema);
  await adoptSession(created.session);
  return { linkCode: created.linkCode, tenantName: created.tenantName };
}

/**
 * 가입 제출 실패 중 카카오 쪽 사정으로 가입 폼을 떠나야 하는 것. expired 는 임시 보관이 없거나 다른 모드라
 * 카카오부터 다시 하고, signed_up 은 그사이 가입이 끝나 로그인으로 간다. 그 밖의 실패는 null(화면이 기존처럼 다룬다).
 */
export function kakaoSignupExit(error: unknown) {
  if (!(error instanceof ApiError)) return null;
  if (
    error.code === KAKAO_ERROR.PENDING_MISSING ||
    error.code === KAKAO_ERROR.PENDING_MODE_MISMATCH
  ) {
    return "expired" as const;
  }
  if (error.code === KAKAO_ERROR.ALREADY_SIGNED_UP) return "signed_up" as const;
  return null;
}

/** 같은 이메일 회원에게 비밀번호 한 번으로 로그인하고 카카오를 연결한다. linked 가 false 면 로그인만 했다. */
export function useKakaoLinkLogin() {
  return useMutation({
    mutationFn: async (password: string) => {
      const loggedIn = await api
        .post("auth/kakao/link-login", { json: { password } })
        .json(kakaoLinkLoginResponseSchema);
      await adoptSession(loggedIn.session);
      return loggedIn.linked;
    },
  });
}

/** 마이페이지 카카오 연결 행. 선생님 화면은 꺼 둔다. */
export function useKakaoStatus(enabled: boolean) {
  return useQuery({
    queryKey: STATUS_KEY,
    queryFn: ({ signal }) =>
      api.get("auth/kakao/status", { signal }).json(kakaoStatusResponseSchema),
    enabled,
  });
}

export function useKakaoUnlink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api.post("auth/kakao/unlink");
    },
    // 404 KAKAO_NOT_LINKED, 409 KAKAO_UNLINK_NEEDS_PASSWORD 도 행과 hasPassword 를 다시 읽는다.
    onSettled: () => queryClient.invalidateQueries({ queryKey: STATUS_KEY }),
  });
}
