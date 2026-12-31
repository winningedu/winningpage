// 발급 계정의 처음 로그인(P9). 로그인 화면의 아이디, 비밀번호 자리에서 새 비밀번호를 받는다.
// 아이디와 임시 비밀번호는 로그인 화면이 메모리에만 들고 넘긴다. 주소, 기록 상태, 저장소, 로그에 남기지 않는다.

import { useMutation } from "@tanstack/react-query";
import {
  type firstLoginBody,
  firstLoginResponseSchema,
} from "@winning/shared/auth/first-login.js";
import { type FormEvent, useEffect, useState } from "react";
import type { z } from "zod";
import { PrimaryButton, TextField } from "@/components/auth";
import { usePwnedPasswordCheck } from "@/hooks/usePwnedPasswordCheck";
import { api } from "@/lib/http/client";
import {
  PASSWORD_MISMATCH_ERROR,
  PASSWORD_RULE_ERROR,
  violatesPasswordRule,
} from "@/lib/passwordRule";
import { PWNED_PASSWORD_MESSAGE } from "@/lib/pwnedPassword";

const PASSWORD_ID = "first-login-password";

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
}

export default function FirstLoginForm({
  identifier,
  tempPassword,
  intro,
  onSignedIn,
}: Props) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  const [errors, setErrors] = useState<Errors>({});
  const pwnedCheck = usePwnedPasswordCheck();
  const firstLogin = useMutation({
    mutationFn: (json: z.input<typeof firstLoginBody>) =>
      api.post("auth/first-login", { json }).json(firstLoginResponseSchema),
  });

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next: Errors = {};
    if (violatesPasswordRule(password)) next.password = PASSWORD_RULE_ERROR;
    else if (confirm !== password) next.confirm = PASSWORD_MISMATCH_ERROR;
    setErrors(next);
    if (next.password || next.confirm) return;
    if (await pwnedCheck.ensureChecked(password)) return;
    const session = await firstLogin.mutateAsync({
      identifier,
      tempPassword,
      password,
    });
    await onSignedIn(session);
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
      <p className="break-keep text-sm font-medium text-ink">{intro}</p>
      <TextField
        id={PASSWORD_ID}
        name="new-password"
        type="password"
        label="새 비밀번호"
        autoComplete="new-password"
        value={password}
        onChange={(value) => {
          setPassword(value);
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
        id="first-login-confirm"
        name="new-password-confirm"
        type="password"
        label="새 비밀번호 확인"
        autoComplete="new-password"
        value={confirm}
        onChange={setConfirm}
        helperText={errors.confirm ?? ""}
        status={errors.confirm ? "error" : "default"}
        helperRole="alert"
      />
      <PrimaryButton type="submit">새 비밀번호로 시작하기</PrimaryButton>
    </form>
  );
}
