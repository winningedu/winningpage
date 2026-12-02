// 카카오 가입 중인 폼이 임시 보관 쿠키의 값(GET /api/auth/kakao/pending)을 받아 칸을 채운다. 카카오 값은 세션 저장소에
// 없어서 새로고침해도 여기서 다시 받는다. 값을 받아 채우기 전(waiting)에는 폼이 잠긴 칸을 비어 있거나 옛 값으로 보이지
// 않도록 아무것도 그리지 않는다. 임시 보관이 사라졌거나 조회가 실패하면 가입 방법 선택으로 보낸다(useKakaoSignupExit).
// exitingKakao: 떠나는 중에는 단계 가드가 목적지를 덮어쓰지 않게 하는 표시. 폼이 제출 실패로 떠날 때도 같이 쓴다.
import { useEffect, useRef } from "react";
import { useSignup } from "@/context/SignupContext";
import { useKakaoPending } from "@/lib/kakao/api";
import { useKakaoSignupExit } from "./useKakaoSignupExit";

export function useKakaoPrefill() {
  const { kakao: kakaoMode, formData, applyKakaoPrefill } = useSignup();
  const exitKakao = useKakaoSignupExit();
  const exitingKakao = useRef(false);
  const pending = useKakaoPending(kakaoMode);
  const data = pending.data;
  // 만료가 아닌 실패(네트워크, 500)도 빈 화면에 머물 수 없어 같은 출구로 보낸다.
  const failed = Boolean(pending.error);

  useEffect(() => {
    if (kakaoMode && data) applyKakaoPrefill(data);
  }, [kakaoMode, data, applyKakaoPrefill]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: exitKakao 는 매 렌더 새 함수다. 만료는 한 번만 처리한다.
  useEffect(() => {
    if (!kakaoMode || !failed || exitingKakao.current) return;
    exitingKakao.current = true;
    exitKakao("expired");
  }, [kakaoMode, failed]);

  // 받은 값이 칸에 들어갔는지는 이메일로 본다(이메일 칸은 잠겨 있어 사용자가 바꾸지 못한다).
  const filled = Boolean(data) && formData.email === data?.email;

  return {
    kakaoLocked:
      kakaoMode && data ? { email: data.email, phone: data.phone } : null,
    waiting: kakaoMode && !filled,
    exitKakao,
    exitingKakao,
  };
}
