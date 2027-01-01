import { useMutation } from "@tanstack/react-query";
import {
  LOGIN_ERROR,
  loginResponseSchema,
} from "@winning/shared/auth/login.js";
import { type FormEvent, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate, useSearchParams } from "react-router";
import {
  AuthLayout,
  AuthTitle,
  PrimaryButton,
  TextField,
  TextLinkButton,
} from "@/components/auth";
import KakaoLoginButton from "@/components/kakao/KakaoLoginButton";
import { site } from "@/config/site";
import { useRedirectIfAuthenticated } from "@/hooks/useRedirectIfAuthenticated";
import { useSignupEnabled } from "@/hooks/useSignupEnabled";
import { ApiError, api } from "@/lib/http/client";
import { KAKAO_COPY } from "@/lib/kakao/copy";
import { safeRedirect } from "@/lib/safeRedirect";
import { supabase } from "@/lib/supabase";
import FirstLoginForm from "@/pages/login/FirstLoginForm";
import { loginFailureMessage } from "@/pages/login/failureMessage";
import LoginLayout from "@/premium/LoginLayout";

const LOGIN_TIMEOUT_MS = 12000;

// W2(첫 비밀번호 설정) 화면 경로. 설계 문서가 경로를 정하지 않아 여기서 정한다.
const FIRST_PASSWORD_PATH = "/teacher/first-password";
const TEACHER_HOME_PATH = "/teacher";

// 아이디 저장. 아이디만 저장하고 비밀번호나 토큰은 저장하지 않는다.
// 저장소가 막힌 환경(사생활 보호 모드 등)에서도 로그인은 되어야 하므로 모두 try/catch 한다.
// 키 이름은 두 사이트가 함께 쓰며, 이미 저장된 아이디를 잃지 않으려고 스쿨멘토 시절 이름을 그대로 둔다.
const SAVED_LOGIN_ID_KEY = "schoolmentor.savedLoginId";

function readSavedLoginId(): string {
  try {
    return localStorage.getItem(SAVED_LOGIN_ID_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeSavedLoginId(identifier: string | null) {
  try {
    if (identifier === null) localStorage.removeItem(SAVED_LOGIN_ID_KEY);
    else localStorage.setItem(SAVED_LOGIN_ID_KEY, identifier);
  } catch {
    // 저장 실패는 로그인 결과에 영향을 주지 않는다.
  }
}

const SERVER_LOGIN_FALLBACK_MESSAGE = "잠시 후 다시 시도해 주세요.";

// 서버 로그인(POST /api/auth/login). 실패 문구는 서버가 정한 그대로 보여 준다.
async function postServerLogin(credentials: {
  identifier: string;
  password: string;
}) {
  return api
    .post("auth/login", { json: credentials })
    .json(loginResponseSchema);
}

export default function Login() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // 프리미엄은 선생님도 첫 화면이 홈이다. 컨설턴트 단추가 붙인 /teacher 는 요청이 없는 것으로 본다.
  const rawRedirect = params.get("redirect");
  const redirect =
    site.features.premiumSite && safeRedirect(rawRedirect) === TEACHER_HOME_PATH
      ? null
      : rawRedirect;
  const redirectTo = safeRedirect(redirect);
  // 가입 오픈 여부(app_settings.signup_enabled) — false/로딩 중(null)이면
  // 회원가입 안내 문단을 숨긴다(Header.tsx와 동일 원칙).
  const signupEnabled = useSignupEnabled();

  const [savedLoginId] = useState(readSavedLoginId);
  const [email, setEmail] = useState(savedLoginId);
  const [rememberId, setRememberId] = useState(savedLoginId !== "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  // 비밀번호가 틀린 실패(INVALID)에만 카카오 안내 줄을 붙인다.
  const [showKakaoHint, setShowKakaoHint] = useState(false);
  // 임시 비밀번호가 맞다는 답(FIRST_LOGIN_REQUIRED)의 안내 문구. 있으면 새 비밀번호 칸을 보인다.
  const [firstLoginIntro, setFirstLoginIntro] = useState<string | null>(null);
  const serverLogin = useMutation({ mutationFn: postServerLogin });
  // 이미 로그인된 사용자에게 로그인 폼이 잠깐 노출되는 것을 막는 게이트.
  const sessionChecking = useRedirectIfAuthenticated(redirectTo);

  // 받은 세션을 심고 가려던 곳으로 간다. 세션을 심지 못하면 false.
  async function enterSession(
    result: Awaited<ReturnType<typeof postServerLogin>>,
  ): Promise<boolean> {
    const { error: sessionError } = await supabase.auth.setSession({
      access_token: result.session.access_token,
      refresh_token: result.session.refresh_token,
    });
    if (sessionError) return false;

    writeSavedLoginId(rememberId ? email.trim() : null);
    if (result.mustChangePassword) {
      navigate(FIRST_PASSWORD_PATH, { replace: true });
      return true;
    }
    if (result.isTeacher && !site.features.premiumSite) {
      // 교사는 교사 콘솔 안으로 가는 redirect 만 따르고, 그 외에는 콘솔 첫 화면으로 보낸다.
      const insideConsole =
        redirectTo === TEACHER_HOME_PATH ||
        redirectTo.startsWith(`${TEACHER_HOME_PATH}/`);
      window.location.replace(insideConsole ? redirectTo : TEACHER_HOME_PATH);
      return true;
    }
    window.location.replace(redirectTo);
    return true;
  }

  // 새 비밀번호 칸을 접고 아이디 칸으로 돌아간다.
  function restartLogin(restartMessage: string) {
    // 칸이 다시 그려진 뒤에 초점을 옮긴다. 보일 문구가 있으면 아이디는 그대로라 비밀번호 칸이다.
    flushSync(() => {
      setFirstLoginIntro(null);
      setPassword("");
      setMessage(restartMessage);
    });
    document
      .getElementById(restartMessage ? "login-password" : "login-email")
      ?.focus();
  }

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (loading) return;

    setLoading(true);
    setMessage("");
    setShowKakaoHint(false);

    try {
      const result = await Promise.race([
        serverLogin.mutateAsync({ identifier: email, password }),
        new Promise<never>((_, reject) => {
          window.setTimeout(
            () => reject(new Error("login_timeout")),
            LOGIN_TIMEOUT_MS,
          );
        }),
      ]);

      if (!(await enterSession(result))) {
        setMessage(SERVER_LOGIN_FALLBACK_MESSAGE);
      }
      setLoading(false);
    } catch (error) {
      // 서버가 답한 실패(잠금, 틀린 비밀번호 등)는 그 문구를 그대로 보여 준다.
      if (error instanceof ApiError && error.status !== null) {
        if (error.code === LOGIN_ERROR.FIRST_LOGIN_REQUIRED) {
          setFirstLoginIntro(error.detail);
          setLoading(false);
          return;
        }
        setMessage(loginFailureMessage(error));
        setShowKakaoHint(error.code === LOGIN_ERROR.INVALID);
        setLoading(false);
        return;
      }

      console.error("로그인 처리 오류:", error);

      if (error instanceof Error && error.message === "login_timeout") {
        setMessage(
          "로그인 응답이 지연되고 있어요. 새로고침 후 다시 시도해 주세요.",
        );
      } else {
        setMessage("로그인 처리 중 문제가 생겼어요. 다시 시도해 주세요.");
      }

      setLoading(false);
    }
  }

  const canSubmit = email.trim().length > 0 && password.length > 0;

  if (sessionChecking) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F7F4EF] pt-16 text-[#0D1B2A]">
        <div className="rounded-2xl border border-[#0D1B2A]/10 bg-white px-6 py-4 text-sm font-extrabold shadow-[0_1.125rem_2.8125rem_rgba(13,27,42,0.10)]">
          로그인 상태 확인 중...
        </div>
      </main>
    );
  }

  // width="login": 로그인만 콘텐츠 컬럼 460px(28.75rem) — 시안 실측.
  // 회원가입·약관 화면은 AuthLayout 기본값(400px)을 그대로 쓴다.
  const Layout = site.features.premiumSite ? LoginLayout : AuthLayout;

  return (
    <Layout width="login">
      {/* variant="login": 시안 실측 타입 스케일(390 24px w700 lh34 / 1920 36px w700 lh50,
          ls -0.02em)을 로그인에만 적용한다 — AuthTitle 기본값은 회원가입·약관 20여 화면이
          공유하므로 건드리지 않는다.
          line1Color="title": 시안 1882:9058 픽셀 실측이 1줄 #181d24(ink.title) +
          2줄 #013262(primary)다. 2줄은 컴포넌트 기본값 primary 그대로라 생략한다.
          문구는 코드값 유지(시안 1882 계열의 '로그인 후 …' 는 구버전 목업 — 사용자 확정). */}
      <AuthTitle
        variant="login"
        line1Color="title"
        line1="진학의 첫단추,"
        line2={`${site.siteName}에서 시작해요`}
      />

      {/* placeholder 색: 시안 실측 #d7d7d7 = line 토큰. TextField 기본값은 ink-sub(#808080)
          인데, 이 컴포넌트는 회원가입·약관 폼 전체가 공유하므로 전역 기본값을 바꾸지 않고
          로그인 폼 안에서만 자식 input 에 얹는다(tailwind.config.js 의 line 토큰 주석도
          placeholder 를 이 색으로 규정하고 있어, 전역 정리는 별도 판단 사안).
          입력 글자 크기는 390 시안이 14px 이지만 16px 를 유지한다 — iOS Safari 는 16px
          미만 입력에 포커스하면 페이지를 확대해 결제 직전 화면이 튄다. */}
      {firstLoginIntro !== null ? (
        <FirstLoginForm
          identifier={email}
          tempPassword={password}
          intro={firstLoginIntro}
          onSignedIn={enterSession}
          onRestart={restartLogin}
        />
      ) : (
        <form
          onSubmit={handleLogin}
          className="flex w-full flex-col gap-3 [&_input]:placeholder:font-medium [&_input]:placeholder:text-line"
        >
          <TextField
            id="login-email"
            name="username"
            type="text"
            value={email}
            onChange={setEmail}
            placeholder="아이디 또는 이메일을 입력해 주세요."
            autoComplete="username"
            required
          />

          <TextField
            id="login-password"
            name="password"
            type="password"
            value={password}
            onChange={setPassword}
            placeholder="비밀번호를 입력해 주세요."
            autoComplete="current-password"
            required
            // helperText는 string(exactOptionalPropertyTypes, undefined 불가) —
            // TextField가 내부에서 truthy 체크만 하므로 ""는 undefined와 동일하게 렌더된다.
            helperText={message}
            status={message ? "error" : "default"}
            helperRole="alert"
          />

          {showKakaoHint && (
            <p className="-mt-1 break-keep text-xs text-error">
              {KAKAO_COPY.loginFailedHint}
            </p>
          )}

          <label className="flex items-center gap-2 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={rememberId}
              onChange={(e) => setRememberId(e.target.checked)}
            />
            아이디 저장
          </label>

          {/* 버튼 라벨 시안 실측: 390 16px w700 lh20 / 1920 20px w700 lh20.
              PrimaryButton 기본값은 16px w600(회원가입 플로우 공용)이라 로그인에서만
              무게·sm 크기를 덮어쓴다. 높이(3.25rem)는 그대로 두므로 lh 20px 는 1줄
              수직 중앙 정렬에 영향이 없다. 비활성 라벨색은 시안 #fbfbfb 이지만
              토큰이 없고 백색과 육안 구분이 안 되는 값이라 text-white 를 유지한다. */}
          <PrimaryButton
            type="submit"
            disabled={!canSubmit || loading}
            loading={loading}
            weight="bold"
            className="leading-5 sm:text-xl sm:leading-5 md:mt-8"
          >
            {loading ? "로그인 처리 중..." : "로그인"}
          </PrimaryButton>
        </form>
      )}

      {/* 새 비밀번호를 정하는 동안에는 다른 길을 보이지 않는다. */}
      {firstLoginIntro === null && (
        <>
          {site.features.premiumSite && (
            <p className="break-keep text-center text-xs font-medium text-ink">
              아이디나 비밀번호를 잃으셨으면 위닝에듀에 문의해 주세요
            </p>
          )}

          {/* 간편 로그인(카카오). 구분선 양옆 선과 글자, 그 아래 공식 카카오 버튼.
          redirect 는 원본 값을 넘기고, 돌아온 화면(KakaoLanding)이 safeRedirect 를 적용한다. */}
          <div className="flex w-full items-center gap-3 text-xs font-medium text-ink-sub sm:text-sm">
            <span aria-hidden="true" className="h-px flex-1 bg-line" />
            <span className="shrink-0">{KAKAO_COPY.divider}</span>
            <span aria-hidden="true" className="h-px flex-1 bg-line" />
          </div>
          <KakaoLoginButton
            intent="login"
            redirect={redirect}
            onEmailSignup={() => navigate("/signup")}
          />

          {/* 아이디·비밀번호 찾기(QA 지시 2026-08-21) — 로그인 박스 하단, 회원가입 안내
          위에 배치한다. 색·굵기는 하단 회원가입 안내와 같은 톤(ink, xs)으로 맞춘다. */}
          <p className="flex items-center justify-center gap-2 text-xs font-medium text-ink sm:text-base">
            <TextLinkButton as="link" to="/login/find-id" tone="ink" size="xs">
              아이디 찾기
            </TextLinkButton>
            <span aria-hidden="true" className="text-line">
              |
            </span>
            <TextLinkButton
              as="link"
              to="/login/find-password"
              tone="ink"
              size="xs"
            >
              {site.findPasswordLabel}
            </TextLinkButton>
          </p>

          {/* 하단 안내 시안 실측: 390 12px w500 / 1920 16px w500, 링크는 같은 크기의 w700.
          색은 두 요소 모두 #36393e 로 토큰이 없다 — sRGB 거리상 ink(#525252)가
          ink.title(#181d24)보다 가까워(약 42.5 vs 48.6) ink 로 맞춘다. 시안이 링크를
          네이비가 아닌 본문색 + 굵기로만 구분하므로 tone 도 primary → ink 로 되돌린다. */}
          {signupEnabled && (
            <p className="whitespace-nowrap text-center text-xs font-medium text-ink sm:text-base">
              아직 {site.brandName} 회원이 아니신가요?{" "}
              <TextLinkButton
                as="link"
                to="/signup"
                tone="ink"
                size="xs"
                weight="bold"
                className="sm:text-base"
              >
                회원가입
              </TextLinkButton>
            </p>
          )}
        </>
      )}
    </Layout>
  );
}
