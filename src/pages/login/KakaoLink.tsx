// 같은 이메일 회원에게 비밀번호 한 번으로 로그인하고 카카오를 연결하는 화면(/login/kakao/link, copy.md 3절).
import { useEffect } from "react";
import { useNavigate } from "react-router";
import { AuthLayout, AuthTitle } from "@/components/auth";
import { useKakaoPending } from "@/lib/kakao/api";
import { KAKAO_COPY, kakaoLinkBody } from "@/lib/kakao/copy";

// 서버 maskEmail(api/_routes/account/find-account-by-phone.ts)과 같은 모양이다. src/ 는 api/ 를 가져오지 못해 복사한다.
function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "****";

  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const domainName = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";

  const maskedLocal =
    local.length <= 2 ? `${local.slice(0, 1)}*` : `${local.slice(0, 2)}****`;
  const maskedDomain =
    domainName.length <= 2
      ? `${domainName.slice(0, 1)}*`
      : `${domainName.slice(0, 2)}***`;

  return `${maskedLocal}@${maskedDomain}${tld}`;
}

export default function KakaoLink() {
  const navigate = useNavigate();
  const pending = useKakaoPending(true);
  const usable = pending.data?.mode === "link";
  const unusable = pending.isError || (pending.data !== undefined && !usable);

  // 임시 보관이 없거나 연결용이 아니면 로그인으로 돌려보내 실패를 알린다.
  useEffect(() => {
    if (unusable) {
      navigate("/login", { replace: true, state: { kakaoNotice: "error" } });
    }
  }, [unusable, navigate]);

  if (!pending.data || !usable) return null;

  return (
    <AuthLayout>
      <AuthTitle
        line1={KAKAO_COPY.linkTitle}
        line2={KAKAO_COPY.linkTitleLine2}
      />
      <div className="flex flex-col gap-1 break-keep text-center text-sm text-ink">
        <p>{kakaoLinkBody(maskEmail(pending.data.email))}</p>
        <p>{KAKAO_COPY.linkBodyLine2}</p>
      </div>
    </AuthLayout>
  );
}
