// 2단계 소속 확인(사 #100, #7, 결정 r4). 소속코드를 확인하면 기관명이 보인다.

import { useState } from "react";
import {
  AuthTitle,
  OutlineButton,
  PrimaryButton,
  TextField,
} from "@/components/auth";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { useSignup } from "@/context/SignupContext";
import { isValidTenantCodeFormat, normalizeTenantCode } from "@/lib/tenantCode";
import { useLookupTenant } from "@/pages/signup/school/api";
import { TENANT_MESSAGES } from "@/pages/signup/school/copy";
import StepActions from "@/pages/signup/school/StepActions";
import type { SubmitError } from "@/pages/signup/school/types";

interface TenantStepProps {
  onPrev: () => void;
  onNext: () => void;
  submitError: SubmitError | null;
}

export default function TenantStep({
  onPrev,
  onNext,
  submitError,
}: TenantStepProps) {
  const { formData, updateFormData, tenant, setTenant, updateVerification } =
    useSignup();
  const [error, setError] = useState("");
  const lookup = useLookupTenant();
  const [confirmingCatchAll, setConfirmingCatchAll] = useState(false);

  const foundTenant = tenant && !tenant.isCatchAll ? tenant : null;
  const isCodeEmpty = formData.orgCode.trim() === "";

  const helperText = foundTenant?.name ?? (error || submitError?.message || "");
  const fieldStatus = (() => {
    if (foundTenant) return "success";
    return error || submitError ? "error" : "default";
  })();

  function handleCodeChange(value: string) {
    updateFormData({ orgCode: value });
    setTenant(null);
    // 휴대폰 중복은 소속 안에서 보므로 소속이 바뀌면 인증도 다시 받는다.
    updateVerification("phone", { requested: false, verified: false });
    setError("");
  }

  // 코드를 비운 채 다음을 누르면 기타 소속으로 가입할지 먼저 묻는다(결정 r4).
  function handleNext() {
    if (foundTenant || tenant?.isCatchAll) {
      onNext();
      return;
    }
    setConfirmingCatchAll(true);
  }

  function handleCatchAll() {
    setTenant({ isCatchAll: true });
    setConfirmingCatchAll(false);
    onNext();
  }

  async function handleCheck() {
    if (!isValidTenantCodeFormat(formData.orgCode)) {
      setError(TENANT_MESSAGES.notFound);
      return;
    }

    setError("");
    const result = await lookup.mutateAsync(
      normalizeTenantCode(formData.orgCode),
    );

    if (result.ok) {
      setTenant({ isCatchAll: false, ...result.tenant });
      return;
    }

    setError(
      result.reason === "too_many"
        ? TENANT_MESSAGES.tooMany
        : TENANT_MESSAGES.notFound,
    );
  }

  return (
    <>
      <AuthTitle line1="소속을 확인해 주세요" line1Color="ink" />

      <TextField
        label="소속코드"
        id="school-org-code"
        name="orgCode"
        size="lg"
        className="w-full"
        value={formData.orgCode}
        onChange={handleCodeChange}
        actionLabel="확인"
        onAction={handleCheck}
        actionDisabled={lookup.isPending}
        helperText={helperText}
        status={fieldStatus}
        autoComplete="off"
      />

      <StepActions
        onPrev={onPrev}
        onNext={handleNext}
        nextDisabled={!isCodeEmpty && !foundTenant}
      />

      <Dialog open={confirmingCatchAll} onOpenChange={setConfirmingCatchAll}>
        <DialogContentBox showCloseButton={false}>
          <DialogTitle>{TENANT_MESSAGES.askCatchAll}</DialogTitle>
          <div className="flex gap-3">
            <OutlineButton onClick={() => setConfirmingCatchAll(false)}>
              코드 입력하기
            </OutlineButton>
            <PrimaryButton onClick={handleCatchAll}>
              기타 소속으로 가입
            </PrimaryButton>
          </div>
        </DialogContentBox>
      </Dialog>
    </>
  );
}
