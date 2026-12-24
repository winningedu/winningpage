import { useCallback, useEffect, useState } from "react";
import MyPageModalShell from "@/components/mypage/MyPageModalShell";
import ModalFooter from "@/components/mypage/modal/ModalFooter";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ApiError } from "@/lib/http/client";
import { useSetTenant } from "@/lib/mypage/hooks";
import { QA_ACCOUNT_MESSAGE } from "@/lib/qaAccount";
import { isValidTenantCodeFormat, normalizeTenantCode } from "@/lib/tenantCode";

interface OrgCodeModalProps {
  open: boolean;
  profileId?: string | undefined;
  onClose: () => void;
  onChanged?: (tenantName: string) => void;
}

// 소속코드 입력 모달 — 가입 시 소속코드를 입력하지 않은 학생이 나중에 1회
// 입력할 수 있게 한다(2026-09-01, 2026-09-22 tenant 전환으로 fn_set_my_tenant
// RPC 경유로 전면 교체). 입력하면 결제 화면에서 소속 한정 특가가 노출된다
// (products.tenant_id 매칭, fn_matched_tenant_ids).
//
// profiles.tenant_id는 이제 직접 update가 트리거(fn_profiles_lock_tenant,
// WC070)로 막힌다 — 반드시 fn_set_my_tenant RPC를 거쳐야 한다. 이미 소속이
// 설정된 사용자는 ProfileTab이 이 모달 진입 버튼 자체를 숨긴다(1회 입력 원칙)
// — 그래도 레이스(다른 탭에서 먼저 설정)로 여기까지 열릴 수 있어 WC071도
// 방어적으로 처리한다.
const ORG_CODE_MAX_LENGTH = 20;

const FIELD_CLASS =
  "h-13 w-full rounded-xl border border-line px-4 text-[0.9375rem] text-ink outline-hidden focus:border-accent";

// POST /api/mypage/tenant 가 fn_set_my_tenant 의 errcode 를 problem code 로 돌려준다(packages/shared/mypage/tenant.ts)
// (supabase/migrations/20260922002935_tenant_id_columns_backfill.sql,
// 20260922002929_tenants_core.sql). RefundRequestModal.tsx의 REFUND_ERROR_TEXT와
// 동일 패턴(code로 매칭).
const TENANT_ERROR_TEXT: Record<string, string> = {
  // WC071: 이미 소속이 설정됨(재설정은 어드민 경로 전용).
  tenant_already_set: "이미 소속이 설정되어 있어요.",
  // WC068: 최근 1시간 실패 시도 10회 초과(레이트리밋).
  too_many_tenant_attempts:
    "시도 횟수를 초과했어요. 잠시 후 다시 시도해 주세요.",
  // WC103: QA 계정이 QA 계정이 없는 기관으로 옮기려 함(QA 계정 보호).
  QA_ACCOUNT_RESTRICTED: QA_ACCOUNT_MESSAGE,
  // fn_set_my_tenant 가 0행을 돌려준 경우(없는 코드, raise 하면 시도 기록이 롤백돼 한도가 무력해진다).
  tenant_code_not_found:
    "존재하지 않는 소속코드입니다. 소속코드를 다시 확인해 주세요.",
};
const TENANT_UNKNOWN_ERROR_TEXT =
  "저장에 실패했습니다. 잠시 후 다시 시도해 주세요.";

export default function OrgCodeModal({
  open,
  profileId,
  onClose,
  onChanged,
}: OrgCodeModalProps) {
  const [orgCode, setOrgCode] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const setTenant = useSetTenant();
  const saving = setTenant.isPending;

  useEffect(() => {
    if (!open) return;
    setOrgCode("");
    setErrorMsg("");
  }, [open]);

  const trimmed = orgCode.trim();
  const canSubmit = !saving && profileId !== undefined && trimmed !== "";

  const handleSubmit = useCallback(() => {
    if (!canSubmit || profileId === undefined) return;

    // 형식 검증 — "존재하는 코드인지"는 서버만 판정하므로 여기서는 8자
    // 허용 알파벳 형식만 막는다(apps/web/src/pages/signup 폼들과 동일 규칙).
    if (!isValidTenantCodeFormat(trimmed)) {
      setErrorMsg("소속코드 형식을 확인해 주세요. (영문·숫자 8자)");
      return;
    }

    setErrorMsg("");

    setTenant.mutate(normalizeTenantCode(trimmed), {
      onSuccess: ({ name }) => {
        onChanged?.(name);
        onClose();
      },
      onError: (error) => {
        console.error("소속코드 저장 실패:", error);
        setErrorMsg(
          (error instanceof ApiError && TENANT_ERROR_TEXT[error.code]) ||
            TENANT_UNKNOWN_ERROR_TEXT,
        );
      },
    });
  }, [canSubmit, profileId, trimmed, setTenant, onChanged, onClose]);

  if (!open) return null;

  return (
    <MyPageModalShell
      open={open}
      onClose={onClose}
      size="sm"
      title="소속코드를 입력해주세요"
      footer={
        <ModalFooter
          buttons={[
            {
              key: "cancel",
              label: "취소",
              variant: "neutral",
              onClick: onClose,
            },
            {
              key: "submit",
              label: saving ? "저장 중..." : "저장",
              variant: "primary",
              disabled: !canSubmit,
              onClick: handleSubmit,
            },
          ]}
        />
      }
    >
      <ScrollArea className="flex-1 px-6">
        <label className="mt-6 block">
          <span className="text-[0.8125rem] font-semibold text-ink">
            소속코드
          </span>
          <input
            type="text"
            value={orgCode}
            onChange={(e) => {
              setOrgCode(e.target.value);
              setErrorMsg("");
            }}
            placeholder="영문·숫자 8자리 소속코드 입력"
            maxLength={ORG_CODE_MAX_LENGTH}
            className={`mt-2 ${FIELD_CLASS}`}
          />
        </label>
        <p className="mt-2 text-xs text-ink-sub">
          소속코드는 한 번 설정하면 스스로 변경할 수 없어요.
        </p>

        {errorMsg && (
          <p className="mt-4 text-[0.8125rem] text-error">{errorMsg}</p>
        )}
      </ScrollArea>
    </MyPageModalShell>
  );
}
