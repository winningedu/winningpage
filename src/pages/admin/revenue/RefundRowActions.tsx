// 환불 신청 내역(REV-02#5, #7)과 환불 처리 대장(REV-04#5, #6) 줄의 관리 버튼. 범용 표(AdminTable)의 rowActions 로 붙는다.
// 상태마다 맞는 버튼만 보인다. "환불완료"로 바로 바꾸는 버튼은 두지 않는다(카드 환불을 마치거나 현금 환불을 완료 처리할 때만 된다).

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { RefundTransitionAction } from "#shared/refund/contract.js";
import LedgerCorrectDialog from "@/pages/admin/revenue/LedgerCorrectDialog";
import LedgerDetailDialog from "@/pages/admin/revenue/LedgerDetailDialog";
import RefundAmountDialog from "@/pages/admin/revenue/RefundAmountDialog";
import RefundDetailDialog from "@/pages/admin/revenue/RefundDetailDialog";
import RefundRejectDialog from "@/pages/admin/revenue/RefundRejectDialog";
import {
  correctLedgerLine,
  transitionRefund,
} from "@/pages/admin/revenue/refundApi";
import { toastRefundFailure } from "@/pages/admin/revenue/refundFailure";
import {
  awaitsAccountCall,
  awaitsParentApproval,
  ledgerActions,
  refundActions,
} from "@/pages/admin/revenue/refundStatus";
import { toastSuccess } from "@/pages/admin/shared/adminToast";

export type RefundRowKind = "request" | "ledger";

interface RefundRowActionsProps {
  kind: RefundRowKind;
  row: Record<string, unknown>;
  /** 환불 신청 메뉴(refundRequests)의 수정 권한. 없으면 상세만 보인다(처리 API 가 같은 권한으로 막는다). */
  canProcess: boolean;
  onChanged: () => void;
}

type OpenDialog = "detail" | "amount" | "reject" | "correct" | null;

const TRANSITION_DONE: Record<RefundTransitionAction, string> = {
  start_review: "검토를 시작했습니다.",
  approve: "환불 신청이 승인되었습니다. 환불 처리 버튼으로 마무리해주세요.",
  reject: "환불 신청이 반려되었습니다.",
};

const LINK =
  "whitespace-nowrap text-xs font-bold text-gray-500 hover:text-blue-600 disabled:cursor-not-allowed disabled:text-gray-300";

export default function RefundRowActions({
  kind,
  row,
  canProcess,
  onChanged,
}: RefundRowActionsProps) {
  const id = Number(row.id);
  const status = String(row.status);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const transition = useMutation({
    mutationFn: ({
      action,
      reason,
    }: {
      action: RefundTransitionAction;
      reason?: string;
    }) =>
      transitionRefund(
        id,
        reason === undefined ? { action } : { action, reason },
      ),
    onSuccess: (_row, { action }) => {
      toastSuccess(TRANSITION_DONE[action]);
      setDialog(null);
      onChanged();
    },
    onError: (error) => toastRefundFailure("환불 신청 처리 실패", error),
  });
  const correct = useMutation({
    mutationFn: (reason: string) =>
      correctLedgerLine(row.source === "manual" ? "manual" : "request", id, {
        reason,
      }),
    onSuccess: () => {
      toastSuccess("대장 줄을 정정했습니다.");
      setDialog(null);
      onChanged();
    },
    onError: (error) => toastRefundFailure("대장 줄 정정 실패", error),
  });
  const run = (action: RefundTransitionAction) => {
    if (!transition.isPending) transition.mutate({ action });
  };

  return (
    <>
      <button
        type="button"
        className={LINK}
        onClick={() => setDialog("detail")}
      >
        상세
      </button>
      {canProcess &&
        kind === "request" &&
        [
          ...refundActions(status),
          ...(awaitsParentApproval(row) || awaitsAccountCall(row)
            ? (["reject"] as const)
            : []),
        ].map((action) =>
          action === "start_review" ? (
            <button
              key={action}
              type="button"
              className={LINK}
              disabled={transition.isPending}
              onClick={() => run("start_review")}
            >
              검토 시작
            </button>
          ) : action === "approve" ? (
            <button
              key={action}
              type="button"
              className={LINK}
              disabled={transition.isPending}
              onClick={() => run("approve")}
            >
              승인
            </button>
          ) : action === "reject" ? (
            <button
              key={action}
              type="button"
              className={LINK}
              onClick={() => setDialog("reject")}
            >
              반려
            </button>
          ) : (
            <button
              key={action}
              type="button"
              className={LINK}
              onClick={() => setDialog("amount")}
            >
              환불처리
            </button>
          ),
        )}
      {canProcess &&
        kind === "ledger" &&
        ledgerActions(status).map((action) => (
          <button
            key={action}
            type="button"
            className={LINK}
            onClick={() => setDialog("amount")}
          >
            완료 처리
          </button>
        ))}
      {canProcess && kind === "ledger" && status === "cash_pending" && (
        <button
          type="button"
          className={LINK}
          onClick={() => setDialog("correct")}
        >
          정정
        </button>
      )}

      {dialog === "detail" &&
        (kind === "request" ? (
          <RefundDetailDialog
            refundRequestId={id}
            canEdit={canProcess}
            onClose={() => setDialog(null)}
          />
        ) : (
          <LedgerDetailDialog row={row} onClose={() => setDialog(null)} />
        ))}
      {dialog === "amount" && (
        <RefundAmountDialog
          refundRequestId={id}
          source={row.source === "manual" ? "manual" : "request"}
          onClose={() => setDialog(null)}
          onChanged={onChanged}
        />
      )}
      {dialog === "correct" && (
        <LedgerCorrectDialog
          pending={correct.isPending}
          onSubmit={(reason) => correct.mutate(reason)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "reject" && (
        <RefundRejectDialog
          pending={transition.isPending}
          accountCall={awaitsAccountCall(row)}
          onSubmit={(reason) => transition.mutate({ action: "reject", reason })}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
