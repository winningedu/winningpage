// 가입 방법 선택(copy.md 1절). 회원 유형을 고른 뒤 카카오로 가입할지 이메일로 가입할지 고른다.
// [이메일로 가입하기]는 기존 이메일 가입 흐름 그대로이고, 남아 있을 수 있는 카카오 임시 보관과 카카오 모드를 지운다.
import { useEffect } from "react";
import { useNavigate } from "react-router";
import {
  AuthLayout,
  AuthTitle,
  OutlineButton,
  TextLinkButton,
} from "@/components/auth";
import KakaoLoginButton from "@/components/kakao/KakaoLoginButton";
import { site } from "@/config/site";
import { useSignup } from "@/context/SignupContext";
import { useClearKakaoPending } from "@/lib/kakao/api";
import { KAKAO_COPY } from "@/lib/kakao/copy";

// 이메일 가입의 다음 단계. 학교 가입은 생년월일을 학생 정보 단계에서 받는다.
function emailSignupPath(memberType: "student" | "parent") {
  if (memberType === "parent") return "/signup/parent";
  return site.features.schoolSignup
    ? "/signup/student"
    : "/signup/student/birth";
}

export default function Method() {
  const navigate = useNavigate();
  const { memberType, kakao, leaveKakao } = useSignup();
  const clearPending = useClearKakaoPending();

  // 유형 없이(새로고침 전 이탈, 직접 URL 진입) 들어오면 유형 선택으로 되돌린다.
  useEffect(() => {
    if (!memberType) navigate("/signup", { replace: true });
  }, [memberType, navigate]);

  if (!memberType) return null;
  const chosenType = memberType;

  function handleEmailSignup() {
    clearPending.mutate();
    if (kakao) leaveKakao();
    navigate(emailSignupPath(chosenType));
  }

  return (
    <AuthLayout>
      <AuthTitle
        line1={KAKAO_COPY.methodTitle[chosenType]}
        line1Color="primary"
        line2={KAKAO_COPY.methodTitleLine2}
        line2Color="ink"
      />

      <div className="flex w-full flex-col gap-3">
        <KakaoLoginButton
          intent="signup"
          redirect={null}
          onEmailSignup={handleEmailSignup}
        />
        <p className="break-keep text-center text-sm font-medium text-ink-sub">
          {KAKAO_COPY.methodHelper}
        </p>
        <OutlineButton tone="muted" onClick={handleEmailSignup}>
          {KAKAO_COPY.emailSignup}
        </OutlineButton>
      </div>

      <p className="text-base text-ink">
        {site.brandName} 회원이신가요?{" "}
        <TextLinkButton
          as="link"
          to="/login"
          tone="primary"
          size="md"
          weight="semibold"
        >
          로그인
        </TextLinkButton>
      </p>
    </AuthLayout>
  );
}
