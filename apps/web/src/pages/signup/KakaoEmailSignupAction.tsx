// 카카오 휴대폰 번호가 중복이라 가입이 거절됐을 때의 출구. 번호가 잠겨 있어 고칠 수 없으므로 카카오 모드를 끝내고
// 가입 방법 선택으로 돌아가 이메일로 가입하게 한다(임시 보관도 버린다).
import { useNavigate } from "react-router";
import { OutlineButton } from "@/components/auth";
import { useSignup } from "@/context/SignupContext";
import { useClearKakaoPending } from "@/lib/kakao/api";
import { KAKAO_COPY } from "@/lib/kakao/copy";

interface KakaoEmailSignupActionProps {
  // 떠나기 직전에 부른다. 단계 가드가 있는 폼이 목적지를 덮어쓰지 않게 막을 때 쓴다.
  onLeave?: () => void;
}

export default function KakaoEmailSignupAction({
  onLeave,
}: KakaoEmailSignupActionProps) {
  const navigate = useNavigate();
  const { leaveKakao } = useSignup();
  const clearPending = useClearKakaoPending();

  function handleClick() {
    onLeave?.();
    clearPending.mutate();
    leaveKakao();
    navigate("/signup/method");
  }

  return (
    <OutlineButton tone="muted" onClick={handleClick}>
      {KAKAO_COPY.emailSignup}
    </OutlineButton>
  );
}
