// 같은 이메일 회원에게 비밀번호 한 번으로 로그인하고 카카오를 연결하는 화면(/login/kakao/link, copy.md 3절).

import { KAKAO_ERROR } from "@winning/shared/auth/kakao.js";
import { LOGIN_ERROR } from "@winning/shared/auth/login.js";
import { type FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  AuthLayout,
  AuthTitle,
  PrimaryButton,
  TextField,
  TextLinkButton,
} from "@/components/auth";
import { useToast } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import {
  useClearKakaoPending,
  useKakaoLinkLogin,
  useKakaoPending,
} from "@/lib/kakao/api";
import { findPasswordLabel, KAKAO_COPY, kakaoLinkBody } from "@/lib/kakao/copy";
import { loginFailureMessage } from "@/pages/login/failureMessage";

// 서버 maskEmail(apps/api/_routes/account/find-account-by-phone.ts)과 같은 모양이다. apps/web/src/ 는 apps/api/ 를 가져오지 못해 복사한다.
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
  const clearPending = useClearKakaoPending();
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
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
    setMessage("");
    linkLogin.mutate(password, {
      onSuccess: (linked) => {
        navigate("/", { replace: true });
        if (linked) toast.success(KAKAO_COPY.linkDone);
        else toast.info(KAKAO_COPY.otherKakaoLinked);
      },
      onError: (error) => {
        // 임시 보관이 사라졌거나 연결용이 아니면 이 화면에서 할 일이 없다.
        if (
          error instanceof ApiError &&
          (error.code === KAKAO_ERROR.PENDING_MISSING ||
            error.code === KAKAO_ERROR.PENDING_MODE_MISMATCH)
        ) {
          navigate("/login", {
            replace: true,
            state: { kakaoNotice: "error" },
          });
          return;
        }
        // 발급 계정은 새 비밀번호를 여기서 받지 않는다. 로그인 화면에서 먼저 정한다.
        if (
          error instanceof ApiError &&
          (error.code === LOGIN_ERROR.FIRST_LOGIN_REQUIRED ||
            error.code === LOGIN_ERROR.TEMP_PASSWORD_EXPIRED)
        ) {
          setMessage(KAKAO_COPY.linkIssuedLoginFirst);
          return;
        }
        // 서버가 답한 실패는 그 문구를 그대로 보여 준다.
        if (error instanceof ApiError && error.status !== null) {
          setMessage(loginFailureMessage(error));
          return;
        }
        console.error("카카오 연결 로그인 오류:", error);
        setMessage("로그인 처리 중 문제가 발생했습니다. 다시 시도해 주세요.");
      },
    });
  }

  // 임시 보관을 버리고 평소 로그인 화면으로 간다.
  function handleOtherMethod() {
    clearPending.mutate();
    navigate("/login");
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
          helperText={message}
          status={message ? "error" : "default"}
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

      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs font-medium text-ink">
        <TextLinkButton
          tone="ink"
          size="xs"
          weight="medium"
          onClick={handleOtherMethod}
        >
          {KAKAO_COPY.linkOtherMethod}
        </TextLinkButton>
        <span aria-hidden="true" className="text-line">
          |
        </span>
        <TextLinkButton
          as="link"
          to="/login/find-password"
          tone="ink"
          size="xs"
          weight="medium"
        >
          {findPasswordLabel()}
        </TextLinkButton>
      </div>
    </AuthLayout>
  );
}
