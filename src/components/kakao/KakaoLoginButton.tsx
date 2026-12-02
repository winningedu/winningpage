// 카카오 로그인 버튼. 카카오 로그인 디자인 가이드와 공식 버튼 리소스를 따른다:
// 컨테이너 #FEE500, 높이 46px 에 모서리 8px(공식 버튼 파일 kakao_login_kr_medium.svg), 심볼은 kakao_login_light.svg 의
// 말풍선 경로와 색을 그대로 쓰고, 글자는 "카카오 로그인" 을 검정 85% 로 쓴다.
// 누르면 지금 화면을 돌아올 곳으로 기억하고 카카오 동의 화면으로 보낸다. 결과 화면이 취소, 실패, 이메일 미인증으로
// 이 화면에 돌려보내면(라우터 state.kakaoNotice) 버튼 아래 문구나 안내 창으로 알린다.
import { useState } from "react";
import { useLocation } from "react-router";
import type { z } from "zod";
import { kakaoStartFailureText, useKakaoStart } from "@/lib/kakao/api";
import { KAKAO_COPY, KAKAO_LOGIN_LABEL } from "@/lib/kakao/copy";
import { rememberKakaoReturn } from "@/lib/kakao/flow";
import type { kakaoIntentSchema } from "../../../shared/auth/kakao.js";
import KakaoEmailDialog from "./KakaoEmailDialog";

interface KakaoLoginButtonProps {
  intent: Exclude<z.output<typeof kakaoIntentSchema>, "link">;
  /** 로그인 뒤 갈 곳. 가입에서는 null. */
  redirect: string | null;
  /** 이메일 미인증 안내 창의 [이메일로 가입하기]. */
  onEmailSignup: () => void;
}

// 공식 심볼(kakao_login_light.svg)의 말풍선만 잘라 보이도록 viewBox 를 경로 범위에 맞춘다. 모양, 비율, 색은 바꾸지 않는다.
const SYMBOL_VIEW_BOX = "13 14 22 21";
const SYMBOL_PATH =
  "M24.0014 14C17.9241 14 13 18.0219 13 22.9825C13 26.1711 15.0368 28.9728 18.1057 30.5656L17.0681 34.5677C17.0295 34.6871 17.0598 34.8151 17.1424 34.9033C17.2029 34.9659 17.2855 35 17.3653 35C17.4341 35 17.5029 34.9772 17.5607 34.9289L22.0196 31.8171C22.661 31.911 23.3215 31.9622 23.9986 31.9622C30.0732 31.9622 35 27.9403 35 22.9797C35 18.0191 30.0759 14 24.0014 14Z";
const SYMBOL_FILL = "#191919";

const RETURNED_TEXT: Record<string, string> = {
  cancelled: KAKAO_COPY.cancelled,
  error: KAKAO_COPY.failed,
};

function returnedNotice(state: unknown): string | null {
  if (
    state &&
    typeof state === "object" &&
    "kakaoNotice" in state &&
    typeof state.kakaoNotice === "string"
  ) {
    return state.kakaoNotice;
  }
  return null;
}

export default function KakaoLoginButton({
  intent,
  redirect,
  onEmailSignup,
}: KakaoLoginButtonProps) {
  const location = useLocation();
  const start = useKakaoStart();
  const notice = returnedNotice(location.state);
  const [dialogOpen, setDialogOpen] = useState(notice === "email_unverified");
  // 주소를 받은 뒤에도 페이지가 바뀔 때까지는 이동 중으로 둔다.
  const leaving = start.isPending || start.isSuccess;
  const message = (() => {
    if (leaving) return "";
    if (start.isError) return kakaoStartFailureText(start.error);
    return (notice && RETURNED_TEXT[notice]) || "";
  })();

  function handleClick() {
    rememberKakaoReturn({
      origin: location.pathname + location.search,
      redirect,
    });
    start.mutate(intent, {
      onSuccess: (authorizeUrl) => window.location.assign(authorizeUrl),
    });
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={leaving}
        className="flex h-11.5 w-full items-center justify-center gap-2 rounded-lg bg-[#FEE500] text-[0.9375rem] font-semibold text-black/85 transition disabled:cursor-wait"
      >
        <svg
          viewBox={SYMBOL_VIEW_BOX}
          aria-hidden="true"
          className="size-4.5 shrink-0"
        >
          <path d={SYMBOL_PATH} fill={SYMBOL_FILL} />
        </svg>
        {leaving ? KAKAO_COPY.leaving : KAKAO_LOGIN_LABEL}
      </button>

      {message && (
        <p role="alert" className="break-keep text-center text-xs text-error">
          {message}
        </p>
      )}

      <KakaoEmailDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onEmailSignup={() => {
          setDialogOpen(false);
          onEmailSignup();
        }}
      />
    </div>
  );
}
