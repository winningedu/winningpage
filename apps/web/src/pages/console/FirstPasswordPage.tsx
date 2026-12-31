// W2 첫 로그인 새 비밀번호(스펙 2절). 사이드바 없이 사이트 헤더만 있는 카드 한 장.
// 임시 비밀번호 칸은 가린 읽기 전용 표시일 뿐 서버로 보내지 않는다(결정 46).

import { useMutation } from "@tanstack/react-query";
import { CONSOLE_ERROR } from "@winning/shared/console/contract.js";
import {
  type FirstPasswordRequest,
  firstPasswordResponseSchema,
} from "@winning/shared/console/first-password.js";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { usePwnedPasswordCheck } from "@/hooks/usePwnedPasswordCheck";
import { ApiError, api } from "@/lib/http/client";
import {
  isPasswordRuleCode,
  PASSWORD_MISMATCH_ERROR,
  PASSWORD_RULE_ERROR,
  violatesPasswordRule,
} from "@/lib/passwordRule";
import {
  PASSWORD_PWNED_CODE,
  PWNED_PASSWORD_MESSAGE,
} from "@/lib/pwnedPassword";
import { supabase } from "@/lib/supabase";
import { afterFirstPasswordPath } from "@/pages/console/ConsoleGate";
import { SAVE_FAILED_MESSAGE } from "@/pages/console/passwordRule";
import TextField from "@/pages/console/TextField";
import { useToast } from "@/pages/console/Toast";
import { useConsoleMe } from "@/pages/console/useConsoleMe";

interface Errors {
  newPassword?: string;
  confirm?: string;
}

export default function FirstPasswordPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { reload } = useConsoleMe();
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [checking, setChecking] = useState(false);
  const pwnedCheck = usePwnedPasswordCheck();

  // me 를 다시 읽어 임시 비밀번호 상태가 풀린 것을 가드가 알게 한 뒤 이동한다.
  const leave = async () => {
    await reload();
    navigate(afterFirstPasswordPath(), { replace: true });
  };

  const setPassword = useMutation({
    mutationFn: async (body: FirstPasswordRequest) => {
      const { session } = await api
        .post("console/first-password", { json: body })
        .json(firstPasswordResponseSchema);
      // 서버가 비밀번호를 바꾸면서 기존 세션을 모두 끝냈으므로 응답의 새 세션으로 바꿔 끼운다.
      const { error } = await supabase.auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      });
      if (error) throw error;
      await leave();
    },
    onError: async (error) => {
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        error.code === CONSOLE_ERROR.NOT_REQUIRED
      ) {
        try {
          await leave();
          return;
        } catch {
          toast.show({ tone: "Error", message: SAVE_FAILED_MESSAGE });
          return;
        }
      }
      if (
        error instanceof ApiError &&
        error.status === 400 &&
        error.code === CONSOLE_ERROR.PASSWORD_SAME_AS_TEMP
      ) {
        setErrors({ newPassword: "임시 비밀번호와 다르게 써 주세요" });
      } else if (
        error instanceof ApiError &&
        error.status === 400 &&
        error.code === PASSWORD_PWNED_CODE
      ) {
        pwnedCheck.markPwned();
      } else if (
        error instanceof ApiError &&
        error.status === 400 &&
        isPasswordRuleCode(error.code)
      ) {
        setErrors({ newPassword: PASSWORD_RULE_ERROR });
      } else {
        toast.show({ tone: "Error", message: SAVE_FAILED_MESSAGE });
      }
    },
  });

  const save = async () => {
    const next: Errors = {};
    if (violatesPasswordRule(newPassword))
      next.newPassword = PASSWORD_RULE_ERROR;
    else if (confirm !== newPassword) next.confirm = PASSWORD_MISMATCH_ERROR;
    setErrors(next);
    if (next.newPassword || next.confirm) return;
    setChecking(true);
    const pwned = await pwnedCheck.ensureChecked(newPassword);
    setChecking(false);
    if (pwned) return;
    setPassword.mutate({ password: newPassword });
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 pb-12">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="flex w-full flex-col gap-5 rounded-2xl border border-line bg-background px-5 py-8 md:w-[27.5rem] md:p-8"
      >
        <h1 className="text-app-section font-bold text-ink-strong">
          새 비밀번호 설정
        </h1>
        <p className="text-app-body text-ink-sub">
          임시 비밀번호로 처음 들어오셨어요. 새 비밀번호를 정해야 다음으로 갈 수
          있어요.
        </p>
        <TextField
          label="임시 비밀번호"
          type="password"
          value="••••••••"
          readOnly
          tabIndex={-1}
        />
        <TextField
          label="새 비밀번호"
          type="password"
          autoComplete="new-password"
          placeholder="8자 이상, 영문과 숫자 포함, 임시 비밀번호와 다르게"
          value={newPassword}
          onChange={(e) => {
            setNewPassword(e.target.value);
            pwnedCheck.reset();
          }}
          onBlur={() => {
            if (!violatesPasswordRule(newPassword))
              pwnedCheck.checkOnBlur(newPassword);
          }}
          error={
            errors.newPassword ??
            (pwnedCheck.pwned ? PWNED_PASSWORD_MESSAGE : undefined)
          }
        />
        <TextField
          label="새 비밀번호 확인"
          type="password"
          autoComplete="new-password"
          placeholder="한 번 더 입력"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={errors.confirm}
        />
        <Button
          type="submit"
          disabled={checking || setPassword.isPending}
          className="h-11 w-full rounded-lg bg-primary text-app-label font-semibold text-primary-foreground md:h-10"
        >
          저장
        </Button>
      </form>
    </div>
  );
}
