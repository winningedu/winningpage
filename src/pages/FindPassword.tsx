// 비밀번호 찾기 — QA 지시 2026-08-21(이메일 링크), QA 시트 147·209행 2026-09-02
// 재확인(휴대폰 인증 경로 추가). 로그인 화면(Login.tsx) 하단 "비밀번호 찾기"
// 링크의 목적지.
//
// 휴대폰 인증 경로 문구 — 2026-09-02 승인(QA 시트 행 147·209, 기존 FindAccount 어조 동일).
//
// 두 가지 방법을 세그먼트로 제공한다. 기본은 휴대폰 인증이다 — QA가 요구한
// "알림톡 또는 이메일 인증코드" 중 이번에 새로 구현하는 쪽이라 우선 노출한다.
//
// ① 휴대폰 인증(신규)
//   FindAccount.tsx와 같은 골격(send-phone-code purpose:'reset_password' 다음
//   verify-phone-code)으로 번호 소유를 증명한 뒤, 회원이 새 비밀번호를 직접 정한다.
//   인증 직후 자동 요청 없이 입력 칸을 보여주고, 제출하면 /api/reset-password-by-phone에
//   password 를 보낸다. 규칙은 두 사이트가 같다.
//   - 서버가 409 choose_account 로 가린 계정 목록을 주고(1개여도), 회원이 계정을 눌러 확인한다.
//   - 관리자도 쓰는 번호면 이메일 링크 재설정을 안내한다.
//   - 비밀번호가 바뀌면 서버가 모든 기기의 세션을 끝낸다.
//
// ② 이메일 링크(기존, 그대로 유지)
//   Supabase resetPasswordForEmail로 재설정 링크를 보내고, 사용자가 그 링크를
//   열면 /login/reset-password(ResetPassword.tsx)로 이동해 새 비밀번호를 정한다.
//   계정 존재 여부를 노출하지 않는 원칙(자세한 이유는 @/lib/authErrors의
//   isServerFailure 주석 참고)은 이 경로만 해당한다 — 휴대폰 경로는 OTP로 번호 소유를 이미
//   증명했으므로 그 원칙의 예외다(find-account-by-phone.ts와 동일 논리).

import { useMutation } from "@tanstack/react-query";
import {
  chooseAccountProblemSchema,
  multipleAccountsProblemSchema,
  RESET_PASSWORD_ERROR,
  resetPasswordResponseSchema,
} from "@winning/shared/account/reset-password-by-phone.js";
import { RESEND_COOLDOWN_SECONDS } from "@winning/shared/auth/cooldown.js";
import { EMAIL_PATTERN } from "@winning/shared/common/email.js";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { z } from "zod";
import {
  AuthLayout,
  AuthTitle,
  ChoiceCard,
  InfoCard,
  PrimaryButton,
  TextField,
  TextLinkButton,
} from "@/components/auth";
import { useCooldown } from "@/hooks/useCooldown";
import { usePwnedPasswordCheck } from "@/hooks/usePwnedPasswordCheck";
import { useSignupEnabled } from "@/hooks/useSignupEnabled";
import { isRateLimited, isServerFailure } from "@/lib/authErrors";
import { ApiError, api } from "@/lib/http/client";
import {
  isValidMobile,
  normalizePhone,
  PHONE_RESEND_COOLDOWN_SECONDS,
  sendPhoneCode,
  verifyPhoneCode,
} from "@/lib/phoneVerification";
import { PWNED_PASSWORD_MESSAGE } from "@/lib/pwnedPassword";
import { supabase } from "@/lib/supabase";
import { isValidPassword } from "@/pages/signup/StudentForm";
import { INFO_MESSAGES } from "@/pages/signup/school/copy";
import TeacherResetPassword from "@/pages/TeacherResetPassword";

type FindMethod = "phone" | "email";
type Audience = "student" | "teacher";
type FieldStatus = "default" | "error" | "success";

type PhoneResetResult =
  | { kind: "changed"; maskedEmail: string; via: "phone" | "guardian_phone" }
  | { kind: "changed_revoke_failed"; message: string }
  | { kind: "expired"; message: string }
  | { kind: "pwned" }
  | { kind: "not_found"; adminAccount: boolean }
  | {
      kind: "choose_account";
      adminAccount: boolean;
      accounts: {
        accountId: string;
        maskedId: string;
        tenantName: string | null;
      }[];
    }
  | {
      kind: "multiple_accounts";
      maskedEmails: string[];
      message: string;
      adminAccount: boolean;
    }
  | { kind: "error"; message: string };

// Supabase 대시보드의 mailer_otp_exp(초 단위, 기본 1800 = 30분)와 같은 값이다.
// 그 설정을 바꾸면 이 분 단위 안내 문구도 같이 바꿔야 어긋나지 않는다.
const RESET_LINK_TTL_MINUTES = 30;

// 소속이 다르면 같은 번호로 계정이 여러 개라 chooseAccount 를 보내 서버가
// 계정 목록(409 choose_account)을 주게 하고, 회원이 직접 정한 새 비밀번호(password)를 함께 보낸다.
function postPhoneReset(request: {
  phone: string;
  password: string;
  accountId?: string;
}) {
  return api
    .post("reset-password-by-phone", {
      json: {
        phone: normalizePhone(request.phone),
        chooseAccount: true,
        ...(request.accountId && { accountId: request.accountId }),
        password: request.password,
      },
    })
    .json(resetPasswordResponseSchema);
}

function toPhoneResetResult(
  response: z.output<typeof resetPasswordResponseSchema>,
): PhoneResetResult {
  if (!response.found) {
    return {
      kind: "not_found",
      adminAccount: response.adminAccount === true,
    };
  }
  return {
    kind: "changed",
    maskedEmail: response.masked_email,
    via: response.via,
  };
}

function toPhoneResetFailure(error: unknown): PhoneResetResult {
  // 응답이 없던 실패(네트워크, 시간 초과)는 연결 안내를 보여 준다.
  if (!(error instanceof ApiError) || error.status === null) {
    return {
      kind: "error",
      message: "연결 상태를 확인한 뒤 다시 시도해 주세요.",
    };
  }

  if (
    error.status === 409 &&
    error.code === RESET_PASSWORD_ERROR.CHOOSE_ACCOUNT
  ) {
    const parsed = chooseAccountProblemSchema.safeParse(error.problem);
    return {
      kind: "choose_account",
      accounts: parsed.success ? parsed.data.accounts : [],
      adminAccount: parsed.success && parsed.data.adminAccount === true,
    };
  }

  if (
    error.status === 409 &&
    error.code === RESET_PASSWORD_ERROR.MULTIPLE_ACCOUNTS
  ) {
    const parsed = multipleAccountsProblemSchema.safeParse(error.problem);
    return {
      kind: "multiple_accounts",
      maskedEmails: parsed.success ? parsed.data.masked_emails : [],
      message: error.detail,
      adminAccount: parsed.success && parsed.data.adminAccount === true,
    };
  }

  // 비밀번호를 정하는 사이 인증 창(10분)이 지났다. 인증부터 다시 받게 한다.
  if (
    error.status === 401 &&
    error.code === RESET_PASSWORD_ERROR.PHONE_NOT_VERIFIED
  ) {
    return { kind: "expired", message: error.detail };
  }
  // 정한 비밀번호가 유출 목록에 있다. 새 비밀번호 칸에 안내를 보여준다.
  if (error.code === RESET_PASSWORD_ERROR.PASSWORD_PWNED) {
    return { kind: "pwned" };
  }
  // 비밀번호는 바뀌었지만 다른 기기 로그아웃에 실패했다. 다시 시도할 오류가 아니라 바뀐 것으로 다룬다.
  if (error.code === RESET_PASSWORD_ERROR.REVOKE_FAILED) {
    return { kind: "changed_revoke_failed", message: error.detail };
  }

  return { kind: "error", message: error.detail };
}

// 번호를 관리자 계정도 쓸 때. 관리자 비밀번호는 휴대폰 경로로 바꾸지 않는다.
function AdminAccountNotice() {
  return (
    <InfoCard variant="info">
      이 번호는 관리자 계정도 쓰고 있어요. 관리자 비밀번호는 이메일 링크로
      재설정해 주세요.
    </InfoCard>
  );
}

// 최상단 탭(두 사이트 공통). 선생님은 아이디와 휴대폰으로 본인을 확인하는 별도 화면이다(결정 103).
function AudienceTabs({
  audience,
  onChange,
}: {
  audience: Audience;
  onChange: (next: Audience) => void;
}) {
  const tabs: { key: Audience; label: string }[] = [
    { key: "student", label: "학생" },
    { key: "teacher", label: "선생님" },
  ];

  return (
    <div
      role="tablist"
      aria-label="비밀번호 찾기 대상"
      className="flex w-full gap-2 rounded-xl bg-surface-card p-1"
    >
      {tabs.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={audience === key}
          onClick={() => onChange(key)}
          className={`h-10 flex-1 rounded-lg text-sm font-semibold transition-colors ${
            audience === key
              ? "bg-white text-primary shadow-sm"
              : "text-ink-sub"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default function FindPassword() {
  const navigate = useNavigate();
  const [audience, setAudience] = useState<Audience>("student");
  // 가입 오픈 여부(app_settings.signup_enabled) — false/로딩 중(null)이면
  // 회원가입 안내 CTA를 숨긴다(Header.tsx와 동일 원칙).
  const signupEnabled = useSignupEnabled();
  const [method, setMethod] = useState<FindMethod>("phone");

  // --- ② 이메일 링크(기존) ---
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [emailMessage, setEmailMessage] = useState("");
  const [emailStatus, setEmailStatus] = useState<FieldStatus>("default");
  const emailCooldown = useCooldown(RESEND_COOLDOWN_SECONDS);

  async function handleSendEmail() {
    const normalizedEmail = email.trim().toLowerCase();

    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setEmailMessage("이메일 형식이 올바르지 않아요.");
      setEmailStatus("error");
      return;
    }

    if (emailCooldown.active) {
      setEmailMessage(`${emailCooldown.remaining}초 후에 다시 보낼 수 있어요.`);
      setEmailStatus("error");
      return;
    }

    setSending(true);
    setEmailMessage("");

    let serverFailed = false;
    let rateLimited = false;

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(
        normalizedEmail,
        { redirectTo: `${window.location.origin}/login/reset-password` },
      );

      // 계정이 없는 경우에는 실패를 숨긴다(파일 상단 주석). 서버 장애·발송
      // 한도 초과는 숨기지 않는다 — 위 isServerFailure 주석 참고.
      if (error) {
        console.error("비밀번호 재설정 메일 발송 오류:", error);
        // rate limit을 먼저 본다 — Supabase가 over_email_send_rate_limit에
        // status 429를 함께 채워 던지는데, isServerFailure는 5xx만 보므로
        // 순서와 무관하게 서로 겹치지 않는다.
        rateLimited = isRateLimited(error);
        serverFailed = !rateLimited && isServerFailure(error);
      }
    } finally {
      setSending(false);

      if (rateLimited) {
        // 쿨다운을 걸지 않는다 — Supabase 쪽 rate limit이 이미 발송을 막고
        // 있으므로 클라이언트가 또 기다리게 할 이유가 없다.
        setEmailMessage(
          "요청이 많아 지금은 메일을 보낼 수 없어요. 잠시 후 다시 시도해 주세요.",
        );
        setEmailStatus("error");
      } else if (serverFailed) {
        // 쿨다운을 걸지 않는다 — 아예 발송되지 않았으므로 60초를 기다리게 할
        // 이유가 없다. 남용은 Supabase 쪽 rate limit 이 계속 막는다.
        setEmailMessage(
          "지금은 메일을 보낼 수 없어요. 잠시 후 다시 시도해 주세요. 계속되면 고객센터로 문의해 주세요.",
        );
        setEmailStatus("error");
      } else {
        emailCooldown.start();
        setEmailMessage(
          `입력하신 이메일로 비밀번호 재설정 링크를 보냈어요. 링크는 ${RESET_LINK_TTL_MINUTES}분간 유효해요. 메일함(스팸함 포함)을 확인해 주세요.`,
        );
        setEmailStatus("success");
      }
    }
  }

  // --- ① 휴대폰 인증(신규) ---
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneRequested, setPhoneRequested] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [phoneMessage, setPhoneMessage] = useState<{
    text: string;
    status: FieldStatus;
  }>({ text: "", status: "default" });
  const [phoneSending, setPhoneSending] = useState(false);
  const phoneCooldown = useCooldown(PHONE_RESEND_COOLDOWN_SECONDS);
  // 서버가 시도를 세므로 같은 코드를 두 번 보내지 않는다(FindAccount.tsx와 동일 관례).
  const lastPhoneAttempt = useRef("");

  const phoneReset = useMutation({ mutationFn: postPhoneReset });
  const [resetting, setResetting] = useState(false);
  const [resetResult, setResetResult] = useState<PhoneResetResult | null>(null);
  // 회원이 새 비밀번호를 직접 정한다. 계정 고르기 뒤 다시 보낼 수 있게 상태로 둔다.
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [formError, setFormError] = useState("");
  const pwnedCheck = usePwnedPasswordCheck();

  async function requestPhoneCode() {
    if (!isValidMobile(phone)) {
      setPhoneMessage({
        text: "전화번호를 올바르게 입력해 주세요.",
        status: "error",
      });
      return;
    }

    if (phoneCooldown.active) {
      setPhoneMessage({
        text: `인증번호는 ${phoneCooldown.remaining}초 후에 다시 보낼 수 있어요.`,
        status: "error",
      });
      return;
    }

    setPhoneSending(true);
    setPhoneMessage({ text: "", status: "default" });

    try {
      const sendResult = await sendPhoneCode(phone, "reset_password");

      if (!sendResult.ok) {
        if (sendResult.retryAfter) phoneCooldown.start();
        setPhoneMessage({ text: sendResult.message, status: "error" });
        return;
      }

      lastPhoneAttempt.current = "";
      setPhoneRequested(true);
      setPhoneCode("");
      phoneCooldown.start();
      setPhoneMessage({
        text: sendResult.dryRun
          ? "테스트 모드예요. 실제 문자는 보내지 않았어요."
          : "카카오톡으로 인증번호를 보냈어요.",
        status: "default",
      });
    } finally {
      setPhoneSending(false);
    }
  }

  // 6자리가 채워지면 곧바로 검증한다 — FindAccount.tsx와 동일 패턴.
  const onPhoneCodeChange = useEffectEvent((code: string) => {
    if (
      code.length !== 6 ||
      !phoneRequested ||
      phoneVerified ||
      lastPhoneAttempt.current === code
    ) {
      return;
    }

    lastPhoneAttempt.current = code;

    verifyPhoneCode(phone, code, "reset_password").then((verifyResult) => {
      if (verifyResult.ok) {
        setPhoneVerified(true);
        setFormError("");
        setPhoneMessage({
          text: "전화번호 인증을 마쳤어요.",
          status: "success",
        });
        return;
      }

      setPhoneMessage({ text: verifyResult.message, status: "error" });

      if (
        verifyResult.reason === "too_many_attempts" ||
        verifyResult.reason === "code_expired"
      ) {
        lastPhoneAttempt.current = "";
      }
    });
  });

  useEffect(() => {
    onPhoneCodeChange(phoneCode);
  }, [phoneCode]);

  // 인증 창이 지났으면 전화번호 단계로 돌아가 인증을 새로 받게 한다(TeacherResetPassword.tsx 의 expired 처리와 같다).
  // 재전송 대기는 그대로 둔다. 풀면 이 경로로 발송 제한을 피해 갈 수 있다.
  function showResetResult(result: PhoneResetResult) {
    setResetting(false);
    if (result.kind === "expired") {
      lastPhoneAttempt.current = "";
      setPhoneRequested(false);
      setPhoneVerified(false);
      setPhoneCode("");
      setNewPassword("");
      setNewPasswordConfirm("");
      pwnedCheck.reset();
      setPhoneMessage({ text: "", status: "default" });
      setFormError(result.message);
      return;
    }
    if (result.kind === "pwned") {
      pwnedCheck.markPwned();
      return;
    }
    setResetResult(result);
  }

  async function submitNewPassword() {
    if (!isValidPassword(newPassword)) {
      setFormError(INFO_MESSAGES.passwordRule);
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setFormError(INFO_MESSAGES.passwordMismatch);
      return;
    }

    setFormError("");
    setResetting(true);
    if (await pwnedCheck.ensureChecked(newPassword)) {
      setResetting(false);
      return;
    }

    setResetResult(null);

    phoneReset
      .mutateAsync({ phone, password: newPassword })
      .then(toPhoneResetResult, toPhoneResetFailure)
      .then(showResetResult);
  }

  function chooseAccount(accountId: string) {
    setResetting(true);
    setResetResult(null);

    phoneReset
      .mutateAsync({ phone, password: newPassword, accountId })
      .then(toPhoneResetResult, toPhoneResetFailure)
      .then(showResetResult);
  }

  function switchMethod(next: FindMethod) {
    if (next === method) return;
    setMethod(next);
  }

  if (audience === "teacher") {
    return (
      <AuthLayout>
        <AudienceTabs audience={audience} onChange={setAudience} />
        <TeacherResetPassword />
        <TextLinkButton
          as="link"
          to="/login"
          tone="ink"
          size="xs"
          weight="bold"
        >
          로그인으로 돌아가기
        </TextLinkButton>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AudienceTabs audience={audience} onChange={setAudience} />
      <AuthTitle
        line1="비밀번호를 잊으셨나요?"
        line2={
          method === "phone"
            ? "가입하신 휴대폰 번호로 인증해 주세요"
            : "가입하신 이메일로 재설정 링크를 보내드려요"
        }
        line2Color="ink"
      />

      <div
        role="tablist"
        aria-label="비밀번호 찾기 방법"
        className="flex w-full gap-2 rounded-xl bg-surface-card p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={method === "phone"}
          onClick={() => switchMethod("phone")}
          className={`h-10 flex-1 rounded-lg text-sm font-semibold transition-colors ${
            method === "phone"
              ? "bg-white text-primary shadow-sm"
              : "text-ink-sub"
          }`}
        >
          휴대폰 인증
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={method === "email"}
          onClick={() => switchMethod("email")}
          className={`h-10 flex-1 rounded-lg text-sm font-semibold transition-colors ${
            method === "email"
              ? "bg-white text-primary shadow-sm"
              : "text-ink-sub"
          }`}
        >
          이메일 링크
        </button>
      </div>

      {method === "phone" && (
        <>
          {!phoneVerified && (
            <div className="flex w-full flex-col gap-5">
              {formError && (
                <p
                  role="alert"
                  className="w-full text-center text-sm text-error"
                >
                  {formError}
                </p>
              )}

              <TextField
                label="전화번호"
                id="find-password-phone"
                name="phone"
                type="tel"
                value={phone}
                onChange={setPhone}
                placeholder="가입 시 등록한 전화번호를 입력해 주세요"
                actionLabel={
                  phoneCooldown.active
                    ? `${phoneCooldown.remaining}초 후 다시 보내기`
                    : phoneRequested
                      ? "인증번호 다시 보내기"
                      : "인증번호 보내기"
                }
                onAction={requestPhoneCode}
                actionDisabled={phoneSending || phoneCooldown.active}
                helperText={phoneMessage.text}
                status={phoneMessage.status}
                autoComplete="tel"
                required
              />

              <TextField
                label="인증번호"
                id="find-password-phone-code"
                name="phoneCode"
                value={phoneCode}
                onChange={(value) =>
                  setPhoneCode(value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="카카오톡으로 보낸 인증번호를 입력해 주세요"
                disabled={!phoneRequested}
              />
            </div>
          )}

          {phoneVerified && resetting && (
            <p className="text-center text-sm text-ink-sub">
              비밀번호를 바꾸는 중이에요...
            </p>
          )}

          {phoneVerified &&
            !resetting &&
            (resetResult === null || resetResult.kind === "error") && (
              <div className="flex w-full flex-col gap-5">
                <TextField
                  label="새 비밀번호"
                  id="find-password-new-password"
                  name="password"
                  type="password"
                  value={newPassword}
                  onChange={(value) => {
                    setNewPassword(value);
                    pwnedCheck.reset();
                  }}
                  onBlur={() => {
                    if (isValidPassword(newPassword))
                      pwnedCheck.checkOnBlur(newPassword);
                  }}
                  helperText={
                    pwnedCheck.pwned
                      ? PWNED_PASSWORD_MESSAGE
                      : INFO_MESSAGES.passwordRule
                  }
                  status={pwnedCheck.pwned ? "error" : "default"}
                  autoComplete="new-password"
                  required
                />

                <TextField
                  label="새 비밀번호 확인"
                  id="find-password-new-password-confirm"
                  name="passwordConfirm"
                  type="password"
                  value={newPasswordConfirm}
                  onChange={setNewPasswordConfirm}
                  autoComplete="new-password"
                  required
                />

                {formError && (
                  <p
                    role="alert"
                    className="w-full text-center text-sm text-error"
                  >
                    {formError}
                  </p>
                )}

                <PrimaryButton
                  onClick={submitNewPassword}
                  disabled={!newPassword || !newPasswordConfirm}
                >
                  비밀번호 바꾸기
                </PrimaryButton>
              </div>
            )}

          {(resetResult?.kind === "changed" ||
            resetResult?.kind === "changed_revoke_failed") && (
            <div className="flex w-full flex-col gap-5">
              {resetResult.kind === "changed_revoke_failed" ? (
                <p
                  role="alert"
                  className="w-full text-center text-sm text-error"
                >
                  {resetResult.message}
                </p>
              ) : (
                <>
                  <InfoCard variant="card" className="text-center">
                    {resetResult.via === "guardian_phone" && (
                      <>
                        학부모 핸드폰으로 등록된 계정이에요.
                        <br />
                      </>
                    )}
                    {resetResult.maskedEmail} 계정이에요.
                  </InfoCard>
                  <p className="w-full text-center text-sm text-ink">
                    비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.
                  </p>
                </>
              )}

              <PrimaryButton onClick={() => navigate("/login")}>
                로그인하러 가기
              </PrimaryButton>
            </div>
          )}

          {resetResult?.kind === "not_found" && resetResult.adminAccount && (
            <div className="flex w-full flex-col gap-5">
              <AdminAccountNotice />
              <PrimaryButton onClick={() => switchMethod("email")}>
                이메일로 재설정하기
              </PrimaryButton>
            </div>
          )}

          {resetResult?.kind === "not_found" && !resetResult.adminAccount && (
            <div className="flex w-full flex-col gap-5">
              <InfoCard variant="info">
                해당 번호로 등록된 계정이 없어요. 아직 가입하지 않으셨다면
                회원가입을 진행해 주세요.
              </InfoCard>

              {signupEnabled && (
                <TextLinkButton as="link" to="/signup" tone="primary" size="md">
                  회원가입하러 가기
                </TextLinkButton>
              )}
            </div>
          )}

          {resetResult?.kind === "choose_account" && (
            <div className="flex w-full flex-col gap-5">
              <p className="w-full text-center text-sm text-ink">
                {resetResult.accounts.length === 1
                  ? "아래 계정의 비밀번호를 바꿔요. 맞으면 계정을 눌러 주세요."
                  : "비밀번호를 바꿀 계정을 골라 주세요."}
              </p>

              <div className="flex w-full flex-col items-center gap-4 md:flex-row md:flex-wrap md:justify-center">
                {resetResult.accounts.map((account) => (
                  <ChoiceCard
                    key={account.accountId}
                    size="md"
                    title={account.maskedId}
                    description={account.tenantName}
                    onClick={() => chooseAccount(account.accountId)}
                  />
                ))}
              </div>

              {resetResult.adminAccount && (
                <>
                  <AdminAccountNotice />
                  <PrimaryButton onClick={() => switchMethod("email")}>
                    이메일로 재설정하기
                  </PrimaryButton>
                </>
              )}
            </div>
          )}

          {resetResult?.kind === "multiple_accounts" && (
            <div className="flex w-full flex-col gap-5">
              <p role="alert" className="w-full text-center text-sm text-error">
                {resetResult.message}
              </p>

              {resetResult.adminAccount && <AdminAccountNotice />}

              {resetResult.maskedEmails.length > 0 && (
                <InfoCard variant="info">
                  <ul className="flex flex-col gap-1">
                    {resetResult.maskedEmails.map((maskedEmail, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: 마스킹된 이메일이라 형제자매 계정끼리 동일 문자열일 수 있다 — 한 번의 조회 응답을 그대로 렌더하는 정적 목록이라 인덱스로 구분해도 안전하다.
                      <li key={`${index}-${maskedEmail}`}>{maskedEmail}</li>
                    ))}
                  </ul>
                </InfoCard>
              )}

              <PrimaryButton onClick={() => switchMethod("email")}>
                이메일로 재설정하기
              </PrimaryButton>
            </div>
          )}

          {resetResult?.kind === "error" && (
            <p role="alert" className="w-full text-center text-sm text-error">
              {resetResult.message}
            </p>
          )}
        </>
      )}

      {method === "email" && (
        <div className="flex w-full flex-col gap-5">
          <TextField
            label="이메일"
            id="find-password-email"
            name="email"
            type="email"
            value={email}
            onChange={setEmail}
            placeholder="가입하신 이메일을 입력해 주세요"
            helperText={emailMessage}
            status={emailStatus}
            autoComplete="email"
            required
          />

          <PrimaryButton
            onClick={handleSendEmail}
            disabled={sending || emailCooldown.active}
            loading={sending}
          >
            {emailCooldown.active
              ? `${emailCooldown.remaining}초 후 다시 보내기`
              : "재설정 링크 보내기"}
          </PrimaryButton>
        </div>
      )}

      <TextLinkButton as="link" to="/login" tone="ink" size="xs" weight="bold">
        로그인으로 돌아가기
      </TextLinkButton>
    </AuthLayout>
  );
}
