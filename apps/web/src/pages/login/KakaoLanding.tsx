// 카카오 결과 화면(/login/kakao). 콜백이 붙여 보낸 result, intent 로 다음 화면을 정한다(CONTRACT 4절 표).
// 세션 교환 쿠키는 한 번만 쓸 수 있어 처리는 화면이 처음 열릴 때 한 번만 한다.
// 새 가입(result=signup)은 가입 흐름 상태에 카카오 값을 채워야 해서 이 화면은 SignupProvider 안에 있다.

import {
  KAKAO_INTENT,
  KAKAO_PENDING_MODE,
  KAKAO_RESULT,
  kakaoIntentSchema,
  kakaoResultSchema,
} from "@winning/shared/auth/kakao.js";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { z } from "zod";
import { site } from "@/config/site";
import { useSignup } from "@/context/SignupContext";
import { useToast } from "@/context/ToastContext";
import { useKakaoPending, useKakaoSessionExchange } from "@/lib/kakao/api";
import {
  decideKakaoLanding,
  kakaoSignupPath,
  takeKakaoReturn,
} from "@/lib/kakao/flow";

type KakaoIntent = z.output<typeof kakaoIntentSchema>;
type KakaoResult = z.output<typeof kakaoResultSchema>;
type KakaoLandingStep = ReturnType<typeof decideKakaoLanding>;
type GoStep = Extract<KakaoLandingStep, { kind: "go" }>;

interface Arrival {
  result: KakaoResult;
  intent: KakaoIntent;
}

// 주소의 값이 하나라도 계약에 없는 값이면 실패로 본다.
function readArrival(params: URLSearchParams): Arrival {
  const result = kakaoResultSchema.safeParse(params.get("result"));
  const intent = kakaoIntentSchema.safeParse(params.get("intent"));
  if (!intent.success) {
    return { result: KAKAO_RESULT.ERROR, intent: KAKAO_INTENT.LOGIN };
  }
  return {
    result: result.success ? result.data : KAKAO_RESULT.ERROR,
    intent: intent.data,
  };
}

export default function KakaoLanding() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const {
    memberType,
    kakao: kakaoMode,
    startKakaoSignup,
    leaveKakao,
  } = useSignup();
  const exchange = useKakaoSessionExchange();
  const [arrival] = useState(() => readArrival(params));
  const [needPending, setNeedPending] = useState(false);
  const pending = useKakaoPending(needPending);
  const saved = useRef<ReturnType<typeof takeKakaoReturn>>(null);
  const started = useRef(false);
  const finished = useRef(false);

  // 화면을 떠나는 길은 모두 여기를 지난다. 한 번 떠나면 다시 움직이지 않는다.
  function go(step: GoStep) {
    if (finished.current) return;
    finished.current = true;
    if (step.toast) toast[step.toast.tone](step.toast.text);
    navigate(step.to, {
      replace: true,
      state: step.notice ? { kakaoNotice: step.notice } : null,
    });
  }

  // 이전 가입 시도가 남긴 카카오 모드가 이번 결과 뒤에도 남지 않게 한다.
  function endStaleKakao() {
    if (kakaoMode) leaveKakao();
  }

  function fail() {
    endStaleKakao();
    const step = decideKakaoLanding(
      KAKAO_RESULT.ERROR,
      arrival.intent,
      saved.current,
    );
    if (step.kind === "go") go(step);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 열릴 때 한 번만 처리한다(세션 교환 쿠키는 한 번만 쓸 수 있다). started 가 두 번째 실행을 막는다.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    saved.current = takeKakaoReturn();
    const step = decideKakaoLanding(
      arrival.result,
      arrival.intent,
      saved.current,
    );

    if (step.kind === "signup") {
      // 프리미엄 사이트는 가입이 없다. 연결된 계정이 없으면 안내만 하고 로그인으로 돌려보낸다(COM-019).
      if (site.features.premiumSite) {
        endStaleKakao();
        go({
          kind: "go",
          to: "/login",
          notice: null,
          toast: {
            tone: "error",
            text: "위닝에듀에서 가입한 뒤 이용해 주세요",
          },
        });
        return;
      }
      setNeedPending(true);
      return;
    }
    endStaleKakao();
    if (step.kind === "go") {
      go(step);
      return;
    }
    exchange.mutate(undefined, {
      onSuccess: () => {
        finished.current = true;
        if (step.toast) toast.info(step.toast);
        navigate(step.to, { replace: true });
      },
      onError: fail,
    });
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 임시 보관 값을 받았을 때 한 번만 움직인다. finished 가 두 번째 실행을 막는다.
  useEffect(() => {
    if (finished.current) return;
    if (pending.isError) {
      fail();
      return;
    }
    const kakao = pending.data;
    if (!kakao) return;
    if (kakao.mode !== KAKAO_PENDING_MODE.SIGNUP) {
      fail();
      return;
    }

    // 가입에서 왔고 고른 유형이 남아 있으면 그 유형으로 이어가고, 아니면 유형 선택부터 한다(copy 6).
    const flowType = arrival.intent === KAKAO_INTENT.SIGNUP ? memberType : null;
    finished.current = true;
    startKakaoSignup(flowType);
    navigate(
      flowType
        ? kakaoSignupPath(flowType, (kakao.birthDate ?? "").replaceAll("-", ""))
        : "/signup",
      { replace: true },
    );
  }, [pending.data, pending.isError]);

  return (
    <main className="flex min-h-screen items-center justify-center px-5">
      <p
        role="status"
        className="rounded-2xl bg-white px-6 py-4 text-sm font-bold text-ink-title shadow-[0_1.125rem_2.8125rem_rgba(13,27,42,0.10)]"
      >
        로그인 상태 확인 중...
      </p>
    </main>
  );
}
