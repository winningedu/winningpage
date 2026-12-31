// W18a 비밀번호 변경 창(스펙 5절). 현재 비밀번호 확인은 서버가 로그인 잠금 흐름으로 처리한다.
// 이 호출의 401 은 "현재 비밀번호가 틀림"이라 로그아웃으로 처리하지 않는다.

import { useMutation } from "@tanstack/react-query";
import {
  type ChangePasswordRequest,
  changePasswordResponseSchema,
  lockedProblemSchema,
} from "@winning/shared/console/change-password.js";
import { CONSOLE_ERROR } from "@winning/shared/console/contract.js";
import { useEffect, useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { usePwnedPasswordCheck } from "@/hooks/usePwnedPasswordCheck";
import { ApiError, api } from "@/lib/http/client";
import {
  isPasswordRuleCode,
  PASSWORD_MISMATCH_ERROR,
  violatesPasswordRule,
} from "@/lib/passwordRule";
import {
  PASSWORD_PWNED_CODE,
  PWNED_PASSWORD_MESSAGE,
} from "@/lib/pwnedPassword";
import { supabase } from "@/lib/supabase";
import Notice from "@/pages/console/Notice";
import { SAVE_FAILED_MESSAGE } from "@/pages/console/passwordRule";
import TextField from "@/pages/console/TextField";
import { useToast } from "@/pages/console/Toast";

interface ChangePasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface Errors {
  current?: string;
  newPassword?: string;
  confirm?: string;
}

const NEW_PASSWORD_ERROR =
  "새 비밀번호가 규칙에 맞지 않아요. 8자 이상, 영문과 숫자를 함께 쓰고 현재 비밀번호와 다르게 써 주세요";
const CURRENT_PASSWORD_ERROR =
  "현재 비밀번호가 맞지 않아요. 다시 입력해 주세요";

export default function ChangePasswordDialog({
  open,
  onOpenChange,
}: ChangePasswordDialogProps) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [checking, setChecking] = useState(false);
  const [done, setDone] = useState(false);
  const [retryMs, setRetryMs] = useState(0);
  const pwnedCheck = usePwnedPasswordCheck();

  // 잠금 시간 동안만 저장을 막는다.
  useEffect(() => {
    if (retryMs <= 0) return;
    const timer = window.setTimeout(() => setRetryMs(0), retryMs);
    return () => window.clearTimeout(timer);
  }, [retryMs]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setCurrent("");
      setNewPassword("");
      setConfirm("");
      setErrors({});
      setDone(false);
      pwnedCheck.reset();
    }
    onOpenChange(next);
  };

  const change = useMutation({
    mutationFn: async (body: ChangePasswordRequest) => {
      const { session } = await api
        .post("console/change-password", { json: body })
        .json(changePasswordResponseSchema);
      const { error } = await supabase.auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      });
      if (error) throw error;
    },
    onSuccess: () => setDone(true),
    onError: (error) => {
      if (!(error instanceof ApiError)) {
        toast.show({ tone: "Error", message: SAVE_FAILED_MESSAGE });
      } else if (error.status === 401 && error.code === CONSOLE_ERROR.INVALID) {
        setErrors({ current: CURRENT_PASSWORD_ERROR });
      } else if (error.status === 429 && error.code === CONSOLE_ERROR.LOCKED) {
        setErrors({ current: error.detail });
        const locked = lockedProblemSchema.safeParse(error.problem);
        setRetryMs((locked.success ? locked.data.retryAfterSeconds : 0) * 1000);
      } else if (error.status === 400 && error.code === PASSWORD_PWNED_CODE) {
        pwnedCheck.markPwned();
      } else if (
        error.status === 400 &&
        (isPasswordRuleCode(error.code) ||
          error.code === CONSOLE_ERROR.PASSWORD_SAME_AS_CURRENT)
      ) {
        setErrors({ newPassword: NEW_PASSWORD_ERROR });
      } else {
        toast.show({ tone: "Error", message: SAVE_FAILED_MESSAGE });
      }
    },
  });

  const save = async () => {
    const found: Errors = {};
    if (violatesPasswordRule(newPassword) || newPassword === current) {
      found.newPassword = NEW_PASSWORD_ERROR;
    } else if (confirm !== newPassword) {
      found.confirm = PASSWORD_MISMATCH_ERROR;
    }
    setErrors(found);
    if (found.newPassword || found.confirm) return;
    setChecking(true);
    const pwned = await pwnedCheck.ensureChecked(newPassword);
    setChecking(false);
    if (pwned) return;
    change.mutate({ currentPassword: current, newPassword });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContentBox
        showCloseButton={false}
        overlayClassName="bg-black/40 supports-backdrop-filter:backdrop-blur-none"
        className="gap-5 rounded-2xl px-5 pt-7 pb-6 shadow-popover ring-0 sm:max-w-[30rem]"
      >
        {done ? (
          <>
            <DialogTitle className="text-app-dialog-title font-semibold tracking-[-0.02em] text-ink-strong">
              비밀번호를 바꿨어요
            </DialogTitle>
            <Notice tone="Info">
              변경 일시가 기록됐어요. 다음 로그인부터 새 비밀번호를 써 주세요
            </Notice>
            <div className="flex justify-end">
              <Button
                type="button"
                onClick={() => handleOpenChange(false)}
                className="h-10 rounded-lg px-5 text-app-label font-semibold"
              >
                확인
              </Button>
            </div>
          </>
        ) : (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            className="flex flex-col gap-5"
          >
            <DialogTitle className="text-app-dialog-title font-semibold tracking-[-0.02em] text-ink-strong">
              비밀번호 변경
            </DialogTitle>
            <TextField
              label="현재 비밀번호"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              error={errors.current}
            />
            <TextField
              label="새 비밀번호"
              type="password"
              autoComplete="new-password"
              placeholder="8자 이상, 영문과 숫자 포함, 현재 비밀번호와 다르게"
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
            <Notice tone="Info">
              8자 이상, 영문과 숫자 포함, 현재 비밀번호와 달라야 해요
            </Notice>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                className="h-10 rounded-lg border-line px-5 text-app-label font-semibold text-primary"
              >
                취소
              </Button>
              <Button
                type="submit"
                disabled={checking || change.isPending || retryMs > 0}
                className="h-10 rounded-lg px-5 text-app-label font-semibold"
              >
                저장
              </Button>
            </div>
          </form>
        )}
      </DialogContentBox>
    </Dialog>
  );
}
