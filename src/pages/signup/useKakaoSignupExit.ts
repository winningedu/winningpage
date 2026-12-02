// 카카오 가입 제출이 카카오 쪽 사정으로 막혔을 때 가입 폼을 떠나는 길(copy.md 11절 문구는 도착 화면의 카카오 버튼이 보인다).
// expired: 임시 보관이 없거나 다른 모드라 카카오 모드를 끝내고 가입 방법 선택에서 다시 시작한다.
// signed_up: 그사이 가입이 끝나 가입 흐름을 비우고 로그인 화면으로 보낸다.
import { useNavigate } from "react-router";
import { useSignup } from "@/context/SignupContext";
import type { kakaoSignupExit } from "@/lib/kakao/api";

type KakaoSignupExit = NonNullable<ReturnType<typeof kakaoSignupExit>>;

export function useKakaoSignupExit() {
  const navigate = useNavigate();
  const { leaveKakao, resetSignup } = useSignup();

  return (exit: KakaoSignupExit) => {
    const state = { kakaoNotice: "error" };
    if (exit === "expired") {
      leaveKakao();
      navigate("/signup/method", { replace: true, state });
      return;
    }
    resetSignup();
    navigate("/login", { replace: true, state });
  };
}
