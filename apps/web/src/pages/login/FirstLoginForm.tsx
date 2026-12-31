// 발급 계정의 처음 로그인(P9). 로그인 화면의 아이디, 비밀번호 자리에서 새 비밀번호를 받는다.
// 아이디와 임시 비밀번호는 로그인 화면이 메모리에만 들고 넘긴다. 주소, 기록 상태, 저장소, 로그에 남기지 않는다.

import { useMutation } from "@tanstack/react-query";
import {
  FIRST_LOGIN_ERROR,
  type firstLoginBody,
  firstLoginResponseSchema,
} from "@winning/shared/auth/first-login.js";
import { LOGIN_ERROR } from "@winning/shared/auth/login.js";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { PrimaryButton, TextField, TextLinkButton } from "@/components/auth";
import { usePwnedPasswordCheck } from "@/hooks/usePwnedPasswordCheck";
import { ApiError, api } from "@/lib/http/client";
import {
  PASSWORD_MISMATCH_ERROR,
  PASSWORD_RULE_ERROR,
  violatesPasswordRule,
} from "@/lib/passwordRule";
import { PWNED_PASSWORD_MESSAGE } from "@/lib/pwnedPassword";
import { loginFailureMessage } from "@/pages/login/failureMessage";

interface Errors {
  password?: string;
  confirm?: string;
}

type Session = z.output<typeof firstLoginResponseSchema>;

interface Props {
  identifier: string;
  tempPassword: string;
  /** 로그인 응답의 안내 문구. */
  intro: string;
  /** 새 비밀번호로 받은 세션을 심고 이동한다. 심지 못하면 false. */
  onSignedIn: (session: Session) => Promise<boolean>;
  /** 아이디 칸으로 돌아가 문구를 보인다. 빈 문구면 아무것도 보이지 않는다. */
  onRestart: (message: string) => void;
}

const PASSWORD_ID = "first-login-password";
const CONFIRM_ID = "first-login-confirm";
const INTRO_ID = "first-login-intro";

// 이 임시 비밀번호로는 더 할 일이 없거나, 처음부터 다시 로그인해야 하는 답.
const RESTART_CODES: ReadonlySet<string> = new Set([
  LOGIN_ERROR.INVALID,
  LOGIN_ERROR.TEMP_PASSWORD_EXPIRED,
  FIRST_LOGIN_ERROR.FIRST_LOGIN_RETRY,
  FIRST_LOGIN_ERROR.PASSWORD_SET_SIGN_IN,
  FIRST_LOGIN_ERROR.REISSUE_NEEDED,
]);
// 응답을 못 받으면 새 비밀번호가 정해졌는지 알 수 없다.
const UNKNOWN_RESULT_MESSAGE =
  "처리 결과를 확인하지 못했어요. 새 비밀번호로 로그인해 보고, 안 되면 받으신 비밀번호로 다시 로그인해 주세요.";
const SESSION_FAILED_MESSAGE =
  "비밀번호를 정했어요. 새 비밀번호로 로그인해 주세요.";

export default function FirstLoginForm({
  identifier,
  tempPassword,
  intro,
  onSignedIn,
  onRestart,
}: Props) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  const [errors, setErrors] = useState<Errors>({});
  const pwnedCheck = usePwnedPasswordCheck();
  const firstLogin = useMutation({
    mutationFn: (json: z.input<typeof firstLoginBody>) =>
      api.post("auth/first-login", { json }).json(firstLoginResponseSchema),
  });

  // 유출 확인부터 이동까지 다시 보내지 않는다.
  const submitting = useRef(false);
  const [sending, setSending] = useState(false);

  function focusField(id: string) {
    document.getElementById(id)?.focus();
  }

  async function save() {
    if (await pwnedCheck.ensureChecked(password)) {
      focusField(PASSWORD_ID);
      return;
    }
    try {
      const session = await firstLogin.mutateAsync({
        identifier,
        tempPassword,
        password,
      });
      if (!(await onSignedIn(session))) onRestart(SESSION_FAILED_MESSAGE);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === null) {
        onRestart(UNKNOWN_RESULT_MESSAGE);
      } else if (RESTART_CODES.has(error.code)) {
        onRestart(error.detail);
      } else {
        if (error.code === FIRST_LOGIN_ERROR.PASSWORD_PWNED) {
          pwnedCheck.markPwned();
        } else {
          setErrors({ password: loginFailureMessage(error) });
        }
        focusField(PASSWORD_ID);
      }
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current) return;
    const next: Errors = {};
    if (violatesPasswordRule(password)) next.password = PASSWORD_RULE_ERROR;
    else if (confirm !== password) next.confirm = PASSWORD_MISMATCH_ERROR;
    setErrors(next);
    if (next.password || next.confirm) {
      focusField(next.password ? PASSWORD_ID : CONFIRM_ID);
      return;
    }
    submitting.current = true;
    setSending(true);
    await save();
    submitting.current = false;
    setSending(false);
  }

  const passwordError =
    errors.password ?? (pwnedCheck.pwned ? PWNED_PASSWORD_MESSAGE : null);

  useEffect(() => {
    document.getElementById(PASSWORD_ID)?.focus();
  }, []);

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="flex w-full flex-col gap-3"
    >
      <p id={INTRO_ID} className="break-keep text-sm font-medium text-ink">
        {intro}
      </p>
      <TextField
        id={PASSWORD_ID}
        aria-describedby={INTRO_ID}
        name="new-password"
        type="password"
        label="새 비밀번호"
        autoComplete="new-password"
        readOnly={sending}
        value={password}
        onChange={(value) => {
          setPassword(value);
          setErrors(({ password: _cleared, ...rest }) => rest);
          pwnedCheck.reset();
        }}
        onBlur={() => {
          if (!violatesPasswordRule(password)) pwnedCheck.checkOnBlur(password);
        }}
        helperText={passwordError ?? PASSWORD_RULE_ERROR}
        status={passwordError ? "error" : "default"}
        helperRole={passwordError ? "alert" : "status"}
      />
      <TextField
        id={CONFIRM_ID}
        name="new-password-confirm"
        type="password"
        label="새 비밀번호 확인"
        autoComplete="new-password"
        readOnly={sending}
        value={confirm}
        onChange={(value) => {
          setConfirm(value);
          setErrors(({ confirm: _cleared, ...rest }) => rest);
        }}
        helperText={errors.confirm ?? ""}
        status={errors.confirm ? "error" : "default"}
        helperRole="alert"
      />
      <PrimaryButton type="submit" disabled={sending} loading={sending}>
        {sending ? "비밀번호 저장 중..." : "새 비밀번호로 시작하기"}
      </PrimaryButton>
      <TextLinkButton
        tone="ink"
        size="xs"
        weight="medium"
        disabled={sending}
        onClick={() => onRestart("")}
      >
        아이디 다시 입력하기
      </TextLinkButton>
    </form>
  );
}
