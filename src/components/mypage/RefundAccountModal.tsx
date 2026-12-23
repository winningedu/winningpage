import { useMutation } from "@tanstack/react-query";
import {
  type setRefundAccountBody,
  setRefundAccountResponse,
} from "@winning/shared/mypage/refund.js";
import { useState } from "react";
import type { z } from "zod";
import MyPageModalShell from "@/components/mypage/MyPageModalShell";
import ModalFooter from "@/components/mypage/modal/ModalFooter";
import RefundAccountFields from "@/components/mypage/RefundAccountFields";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ApiError, api } from "@/lib/http/client";

interface AccountRefund {
  id: number;
  order_name?: string | null;
  account_rejected?: boolean;
}

interface RefundAccountModalProps {
  open: boolean;
  request: AccountRefund | null;
  // 학부모가 동의만 하고 학생이 결제한 주문이다(approval_method='consent_only').
  studentPaid: boolean;
  onClose: () => void;
  onSaved: () => void;
}

// 환불계좌 입력 모달(학부모, 학생 마이페이지). 두 경우에 연다.
// 닫힌(반려, 대체) 주문에 가상계좌 입금이 들어오면 시스템이 환불 신청을 계좌 없이 만든다(fn_open_auto_cancel_refund, 사용자 결정 2026-12-07).
// 토스가 신청의 계좌를 거절하면 결제한 사람이 다시 넣는다(REV-02-1#2). 어느 쪽이든 계좌가 있어야 관리자가 환불처리를 한다.
// 시안 없음. 노출 문구는 신규 카피라 위닝 확인이 필요하다.

const SAVE_ERROR_TEXT: Record<string, string> = {
  WC026: "환불 신청을 찾을 수 없습니다.",
  WC027: "이 환불 신청에 계좌를 넣을 권한이 없습니다.",
  WC058: "은행, 계좌번호, 예금주를 모두 입력해 주세요.",
  WC131:
    "학생 명의 계좌가 없다는 선택은 학생이 결제한 가상계좌 주문에만 할 수 있습니다.",
  WC134: "이미 처리됐거나 계좌를 넣을 수 없는 신청입니다.",
};
const SAVE_UNKNOWN_ERROR_TEXT =
  "저장에 실패했습니다. 잠시 후 다시 시도해 주세요.";

export default function RefundAccountModal({
  open,
  request,
  studentPaid,
  onClose,
  onSaved,
}: RefundAccountModalProps) {
  const [bank, setBank] = useState("");
  const [account, setAccount] = useState("");
  const [holder, setHolder] = useState("");
  const [parentNamed, setParentNamed] = useState(false);
  const save = useMutation({
    mutationFn: (json: z.input<typeof setRefundAccountBody>) =>
      api
        .post("mypage/refund-account", { json })
        .json(setRefundAccountResponse),
    onSuccess: onSaved,
  });

  if (!open || !request) return null;

  const valid =
    Boolean(bank) && account.trim().length > 0 && holder.trim().length > 0;

  return (
    <MyPageModalShell
      open={open}
      onClose={onClose}
      size="sm"
      title={
        request.account_rejected
          ? "환불받을 계좌를 다시 입력해 주세요"
          : "환불받을 계좌를 입력해 주세요"
      }
      subtitle={
        request.account_rejected
          ? "입력하신 계좌로는 환불할 수 없었어요. 계좌번호와 예금주를 확인해 주세요."
          : "입금된 금액을 돌려드리려면 환불계좌가 필요해요."
      }
      footer={
        <ModalFooter
          buttons={[
            {
              key: "close",
              label: "닫기",
              variant: "neutral",
              onClick: onClose,
            },
            {
              key: "save",
              label: save.isPending ? "저장 중..." : "저장",
              variant: "primary",
              disabled: save.isPending || !valid,
              onClick: () =>
                save.mutate({
                  refund_request_id: request.id,
                  refund_bank: bank,
                  refund_account: account.trim(),
                  refund_holder: holder.trim(),
                  // 토스는 예금주가 결제한 구매자와 같아야 환불한다. 학생이 결제한 주문만 학부모 명의 계좌를 고를 수 있다(WC131).
                  ...(studentPaid ? { account_parent_named: parentNamed } : {}),
                }),
            },
          ]}
        />
      }
    >
      <ScrollArea className="flex-1 px-6">
        <p className="mt-6 break-keep wrap-anywhere text-[0.9375rem] font-semibold text-ink">
          {request.order_name}
        </p>
        {studentPaid && (
          <label className="mt-4 flex cursor-pointer items-center gap-2 text-[0.875rem] text-ink">
            <input
              type="checkbox"
              checked={parentNamed}
              onChange={(e) => setParentNamed(e.target.checked)}
            />
            학생 명의 계좌가 없어요
          </label>
        )}
        <RefundAccountFields
          bank={bank}
          account={account}
          holder={holder}
          onBankChange={setBank}
          onAccountChange={setAccount}
          onHolderChange={setHolder}
        />
        {save.error && (
          <p className="mt-4 text-[0.8125rem] text-error">
            {(save.error instanceof ApiError &&
              SAVE_ERROR_TEXT[save.error.code]) ||
              SAVE_UNKNOWN_ERROR_TEXT}
          </p>
        )}
      </ScrollArea>
    </MyPageModalShell>
  );
}
