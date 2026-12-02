// 같은 이메일 회원에게 비밀번호 한 번으로 로그인하고 카카오를 연결하는 화면(/login/kakao/link, copy.md 3절).
import { type FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  AuthLayout,
  AuthTitle,
  PrimaryButton,
  TextField,
} from "@/components/auth";
import { useToast } from "@/context/ToastContext";
import { useKakaoLinkLogin, useKakaoPending } from "@/lib/kakao/api";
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
  const toast = useToast();
  const pending = useKakaoPending(true);
  const linkLogin = useKakaoLinkLogin();
  const [password, setPassword] = useState("");
  const usable = pending.data?.mode === "link";
  const unusable = pending.isError || (pending.data !== undefined && !usable);

  // 임시 보관이 없거나 연결용이 아니면 로그인으로 돌려보내 실패를 알린다.
  useEffect(() => {
    if (unusable) {
      navigate("/login", { replace: true, state: { kakaoNotice: "error" } });
    }
  }, [unusable, navigate]);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (linkLogin.isPending) return;
    linkLogin.mutate(password, {
      onSuccess: (linked) => {
        navigate("/", { replace: true });
        if (linked) toast.success(KAKAO_COPY.linkDone);
        else toast.info(KAKAO_COPY.otherKakaoLinked);
      },
    });
  }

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

      <form onSubmit={handleSubmit} className="flex w-full flex-col gap-3">
        <TextField
          id="kakao-link-password"
          name="password"
          type="password"
          label={KAKAO_COPY.linkPasswordLabel}
          value={password}
          onChange={setPassword}
          placeholder={KAKAO_COPY.linkPasswordPlaceholder}
          autoComplete="current-password"
          required
        />
        <PrimaryButton
          type="submit"
          disabled={password.length === 0 || linkLogin.isPending}
          loading={linkLogin.isPending}
        >
          {linkLogin.isPending
            ? KAKAO_COPY.linkSubmitting
            : KAKAO_COPY.linkSubmit}
        </PrimaryButton>
      </form>
    </AuthLayout>
  );
}
