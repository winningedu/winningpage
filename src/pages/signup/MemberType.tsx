// [B-1] 회원유형 선택 — docs/login-signup-renewal-spec.md §3.3 B-1, 노드 2393:7714.
// 학생 회원 / 학부모 회원을 고르면 SignupContext에 memberType 을 저장하고 가입 방법 선택(/signup/method)으로 이동.
// 로그인 화면에서 카카오 인증을 마치고 온 미가입 회원(카카오 모드)은 방법 선택을 건너뛰고 그 유형의
// 카카오 가입 다음 단계로 바로 간다(copy.md 6절).
// icon: Figma 일러스트 에셋(image 282/283)은 T1 단계에서 재추출되지 않아 제공되지 않는다
// (§6.2) — 임시로 lucide-react 아이콘을 자리표시자로 사용. 실제 일러스트 확보 시 교체 필요.

import { GraduationCap, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  AuthLayout,
  AuthTitle,
  ChoiceCard,
  TextLinkButton,
} from "@/components/auth";
import KakaoNotice from "@/components/kakao/KakaoNotice";
import { site } from "@/config/site";
import { useSignup } from "@/context/SignupContext";
import { kakaoSignupExit, useKakaoPending } from "@/lib/kakao/api";
import { KAKAO_COPY } from "@/lib/kakao/copy";
import { kakaoSignupPath } from "@/lib/kakao/flow";

export default function MemberType() {
  const navigate = useNavigate();
  const { resetForMemberType, kakao: kakaoMode, leaveKakao } = useSignup();
  // 카카오 값(생년월일)은 임시 보관 쿠키에서 받는다. 조회가 실패하면 카카오 모드를 끝낸다.
  // 만료(쿠키 없음)가 아닌 실패는 카카오 가입이 이어지지 않았음을 문구로도 알린다.
  const pending = useKakaoPending(kakaoMode);
  const kakao = kakaoMode ? pending.data : undefined;
  const pendingFailed = Boolean(pending.error);
  const pendingExpired = kakaoSignupExit(pending.error) === "expired";
  const [failedNotice, setFailedNotice] = useState(false);

  useEffect(() => {
    if (!kakaoMode || !pendingFailed) return;
    if (!pendingExpired) setFailedNotice(true);
    leaveKakao();
  }, [kakaoMode, pendingFailed, pendingExpired, leaveKakao]);

  // 유형을 다시 고르는 경우(뒤로가기 등)를 포함해 항상 이 화면이 유형 "전환"의 진입점이므로
  // setMemberType 대신 resetForMemberType을 사용한다 — 이전 유형에서 남은 formData/agreements/
  // verification/signupCompleted/parentSignupCompleted를 함께 초기화해 상태 오염을 막는다
  // (SignupContext 계약 참고). 학부모 카드는 VITE_PARENT_SIGNUP_ENABLED가 꺼져 있어도 일단
  // /signup/parent로 이동시킨다(ParentForm이 "준비 중" 안내를 자체 표시). memberType이
  // 'parent'로 확정되더라도, 학부모 온보딩(E-2~E-8) 각 화면은 parentSignupCompleted 가드로
  // 별도 보호되므로 ParentForm에서 실제 가입을 완료하지 않는 한 하위 화면으로 진입할 수 없다.
  function handleSelect(memberType: "student" | "parent") {
    // 카카오 값을 받는 중에는 어느 길로 갈지 정할 수 없어 기다린다.
    if (kakaoMode && !pending.data && !pending.error) return;
    resetForMemberType(memberType);
    navigate(
      kakao
        ? kakaoSignupPath(
            memberType,
            (kakao.birthDate ?? "").replaceAll("-", ""),
          )
        : "/signup/method",
    );
  }

  return (
    <AuthLayout>
      <KakaoNotice />
      <AuthTitle
        line1="성공적인 진학의 시작,"
        line1Color="primary"
        line2={
          <span className="sm:whitespace-nowrap">
            {site.brandName}에 오신 것을 환영해요
          </span>
        }
        line2Color="ink"
      />

      {failedNotice && (
        <p role="alert" className="break-keep text-center text-xs text-error">
          {KAKAO_COPY.failed}
        </p>
      )}

      {kakao && (
        <p className="break-keep text-center text-base font-medium text-ink">
          {KAKAO_COPY.chooseMemberType}
        </p>
      )}

      <div className="flex w-full flex-col items-center gap-3 md:w-auto md:flex-row">
        <ChoiceCard
          size="lg"
          icon={
            <GraduationCap
              className="h-14 w-14 text-primary"
              strokeWidth={1.5}
            />
          }
          title="학생 회원"
          description="진학 성공을 준비하는 학생이라면"
          onClick={() => handleSelect("student")}
        />

        <ChoiceCard
          size="lg"
          icon={<Users className="h-14 w-14 text-primary" strokeWidth={1.5} />}
          title="학부모회원"
          description="학생 회원의 자녀가 있다면"
          onClick={() => handleSelect("parent")}
        />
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
