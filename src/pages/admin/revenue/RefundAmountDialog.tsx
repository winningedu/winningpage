// 환불 금액 계산 창(REV-01-2). 환불 신청 내역의 "환불처리"와 환불 처리 대장의 "완료 처리"에서 그 건을 실은 채로 연다.
// 위에서부터 취소 상품, 결제 정보, 환불 정보, 환불 방법과 버튼이다. 현금처리중 건은 환불 정보, 환불 방법, 승인 버튼 없이 현금 환불 완료 처리 대기 목록만 보인다(REV-01-2#1).

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { COMPLETE_REFUND_CODE } from "@winning/shared/payment/complete-refund.js";
import type {
  RefundCashBody,
  RefundCashPendingList,
  RefundDetail,
} from "@winning/shared/refund/contract.js";
import { useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { ApiError } from "@/lib/http/client";
import { BANK_OPTIONS } from "@/lib/paymentReceiptFormat";
import { cn } from "@/lib/utils";
import { callConfirmNotice } from "@/pages/admin/revenue/cashRefundNotice";
import { completeManualCashRefund } from "@/pages/admin/revenue/manualRefundApi";
import { usedText, validityText } from "@/pages/admin/revenue/passUsageText";
import RefundAccountInputs from "@/pages/admin/revenue/RefundAccountInputs";
import {
  completeCardRefund,
  completeCashRefund,
  fetchCashAccount,
  fetchCashExport,
  refundCashPendingQuery,
  refundDetailQuery,
  refundKeys,
  startCashRefund,
} from "@/pages/admin/revenue/refundApi";
import { toastRefundFailure } from "@/pages/admin/revenue/refundFailure";
import {
  approveButtonLabel,
  formatWon,
  METHOD_LABEL,
  paymentLines,
  type RefundMethod,
  refundLimit,
  refundLimitNotice,
  validateRefundSubmit,
} from "@/pages/admin/revenue/refundStatus";
import { toastSuccess, toastWarning } from "@/pages/admin/shared/adminToast";
import { downloadCsv } from "@/pages/admin/shared/csvExport";
import { useSensitiveActionGate } from "@/pages/admin/shared/SensitiveActionGate";

interface RefundAmountDialogProps {
  refundRequestId: number;
  /** manual 은 수동처리 대장 줄에서 연 창이다. 환불 신청 상세가 없어 현금 환불 완료 처리 대기 목록만 보인다. */
  source?: "request" | "manual";
  onClose: () => void;
  onChanged: () => void;
}

type CashPendingItem = RefundCashPendingList["items"][number];

type RefundAccount = RefundCashBody["account"];

interface InfoRowProps {
  label: string;
  value: string;
  className?: string | undefined;
}

interface RefundInfoProps {
  /** "환불 금액" 줄의 약관 기준 환불액이다. */
  base: number;
  limit: number;
  adjusting: boolean;
  /** "최종 환불 금액" 칸에 보이는 글자다. */
  entered: string;
  reason: string;
  onAdjustingChange: (adjusting: boolean) => void;
  onEnteredChange: (digits: string) => void;
  onReasonChange: (reason: string) => void;
  /** 금액을 바꾸지 못하는 신청이라 조정 체크를 막는다. */
  locked: boolean;
  /** 상한까지 줄였다는 안내다. */
  notice: string | null;
}

// 서버가 처리 전 검사(처리할 수 있는 상태, 최대 환불 금액, 바뀐 내용)에서 거절한 코드다. 그 창은 다시 쓰지 않는다(REV-01-2#9).
const CLOSING_CODES = new Set(["WC036", "WC037", "WC141", "WC144", "WC166"]);

const EMPTY_ACCOUNT: RefundAccount = { bank: "", account: "", holder: "" };

const cashRowKey = (item: CashPendingItem) => `${item.source}:${item.id}`;

const won = (amount: number | null) =>
  amount === null ? "" : formatWon(amount);

function InfoRow({ label, value, className }: InfoRowProps) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("text-right font-medium", className)}>{value}</dd>
    </div>
  );
}

function CancelledProduct({ detail }: { detail: RefundDetail }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-semibold">
        취소 상품 <span className="text-destructive">1</span>
      </h3>
      <dl className="grid gap-1.5">
        <InfoRow label="상품명" value={detail.order_name ?? ""} />
        <InfoRow label="결제자" value={detail.payer_name ?? ""} />
        <InfoRow label="이용 학생" value={detail.student_name ?? ""} />
        <InfoRow
          label="결제일시"
          value={
            detail.order?.paid_at
              ? formatDateTimeDotted(detail.order.paid_at)
              : ""
          }
        />
        <InfoRow label="사용 횟수" value={usedText(detail.pass_usage)} />
        <InfoRow label="유효기간" value={validityText(detail.pass_usage)} />
        <InfoRow label="환불 사유" value={detail.reason ?? ""} />
        {detail.refund_due_date && (
          <InfoRow label="환불 기한" value={detail.refund_due_date} />
        )}
      </dl>
    </section>
  );
}

function PaymentInfo({ detail }: { detail: RefundDetail }) {
  if (!detail.order) return null;
  const lines = paymentLines(detail.order);
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-semibold">결제 정보</h3>
      <dl className="grid gap-1.5">
        <InfoRow label="정상가" value={won(lines.listPrice)} />
        <InfoRow label="할인가" value={won(lines.discount)} />
        <Separator />
        <InfoRow label="판매가" value={won(lines.salePrice)} />
      </dl>
    </section>
  );
}

function RefundInfo({
  base,
  limit,
  adjusting,
  entered,
  reason,
  onAdjustingChange,
  onEnteredChange,
  onReasonChange,
  locked,
  notice,
}: RefundInfoProps) {
  const struck = adjusting ? "line-through" : undefined;
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-semibold">환불 정보</h3>
      <dl className="grid gap-1.5">
        <InfoRow label="환불 금액" value={formatWon(base)} className={struck} />
      </dl>
      <div className="flex items-center gap-3">
        <label
          htmlFor="refund-final-amount"
          className="shrink-0 text-sm text-muted-foreground"
        >
          최종 환불 금액
        </label>
        <Input
          id="refund-final-amount"
          inputMode="numeric"
          disabled={!adjusting}
          value={entered}
          onChange={(event) =>
            onEnteredChange(event.target.value.replace(/\D/g, ""))
          }
          className="text-right"
        />
        <label className="flex min-h-6 shrink-0 items-center gap-2 py-1 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={adjusting}
            disabled={locked}
            onChange={(event) => onAdjustingChange(event.target.checked)}
          />
          환불 금액 조정
        </label>
      </div>
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
      {adjusting && (
        <>
          <p className="text-sm text-muted-foreground">
            최대 환불 금액: {formatWon(limit)}
          </p>
          <label className="grid gap-1 text-sm" htmlFor="refund-adjust-reason">
            사유입력 :
            <Input
              id="refund-adjust-reason"
              maxLength={200}
              value={reason}
              onChange={(event) => onReasonChange(event.target.value)}
            />
          </label>
        </>
      )}
    </section>
  );
}

const CASH_EXPORT_COLUMNS = [
  { key: "student_name", label: "수강자명" },
  { key: "program_name", label: "프로그램" },
  { key: "refund_amount", label: "환불 금액", type: "money" },
  { key: "processed_at", label: "처리일시", type: "datetime" },
  { key: "bank", label: "은행" },
  { key: "refund_account", label: "계좌번호", type: "digits" },
  { key: "refund_holder", label: "예금주" },
  { key: "account_parent_named", label: "학부모 명의 계좌", type: "yesNo" },
];

const bankLabel = (code: string | null) =>
  BANK_OPTIONS.find((option) => option.value === code)?.label ?? code;

async function downloadCashPending() {
  try {
    const items = await fetchCashExport();
    downloadCsv(
      "현금 환불 완료 처리 대기.csv",
      items.map((item) => ({ ...item, bank: bankLabel(item.refund_bank) })),
      CASH_EXPORT_COLUMNS,
    );
    toastSuccess(
      "CSV 파일이 다운로드되었습니다. (Excel에서 바로 열 수 있습니다)",
    );
  } catch (error) {
    toastRefundFailure("CSV 파일 다운로드 실패", error);
  }
}

function CashAccountLine({ item }: { item: CashPendingItem }) {
  const reveal = useMutation({
    mutationFn: fetchCashAccount,
    onError: (error) => toastRefundFailure("계좌번호 조회 실패", error),
  });
  if (!item.refund_account_masked) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm">
        {bankLabel(item.refund_bank)}{" "}
        {reveal.data?.refund_account ?? item.refund_account_masked}{" "}
        {item.refund_holder}
      </p>
      {!reveal.data && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={reveal.isPending}
          onClick={() => reveal.mutate({ source: item.source, id: item.id })}
        >
          계좌번호 전체 보기
        </Button>
      )}
    </div>
  );
}

function CashPendingList({ onChanged }: { onChanged: () => void }) {
  const { data: items } = useQuery(refundCashPendingQuery);
  // 두 원천(온라인 신청, 수동처리)의 id 는 겹칠 수 있어 출처와 id 를 묶어 줄을 가른다.
  const [proofs, setProofs] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string | null>(null);
  const { requestAccess, gate } = useSensitiveActionGate();
  const complete = useMutation({
    mutationFn: async ({
      id,
      source,
      transferProof,
    }: {
      id: number;
      source: "request" | "manual";
      transferProof: string;
    }) => {
      if (source === "manual") {
        await completeManualCashRefund(id, { transferProof });
      } else {
        await completeCashRefund(id, { transferProof });
      }
    },
    onSuccess: () => {
      toastSuccess("현금 환불이 완료 처리되었습니다.");
      onChanged();
    },
    onError: (error) => toastRefundFailure("현금 환불 완료 처리 실패", error),
  });

  function submit(item: CashPendingItem) {
    const rowKey = cashRowKey(item);
    const transferProof = (proofs[rowKey] ?? "").trim();
    if (!transferProof) {
      setMissing(rowKey);
      return;
    }
    setMissing(null);
    complete.mutate({ id: item.id, source: item.source, transferProof });
  }

  function requestDownload() {
    const count = items?.length ?? 0;
    if (count === 0) {
      toastWarning("내보낼 표 데이터가 없습니다.");
      return;
    }
    requestAccess({
      action: "download",
      resourceKey: "refundRequests",
      title: "현금 환불 대기 목록 다운로드",
      description: `현금 환불 완료 처리 대기 ${count}건의 전체 계좌번호가 CSV로 저장됩니다.`,
      rowCount: count,
      onGranted: downloadCashPending,
    });
  }

  return (
    <section aria-label="현금 환불 완료 처리 대기" className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">현금 환불 완료 처리 대기</h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={requestDownload}
        >
          엑셀 다운로드
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        현금 환불 완료 처리 대기 목록에서 송금 증빙을 적고 완료 처리해 주세요.{" "}
        학부모 명의 계좌로 보내는 건은 송금 전에 결제한 학생과 통화해 계좌를
        확인하고, 송금 내역에 통화 확인 시각을 같이 적어 주세요.
      </p>
      <ul className="grid gap-3">
        {items?.map((item) => (
          <li
            key={cashRowKey(item)}
            className="grid gap-1.5 rounded-md border p-3"
          >
            <p className="text-sm">
              {item.student_name}, {item.program_name},{" "}
              {formatWon(item.refund_amount)}
              {item.account_parent_named && (
                <span className="ml-2 text-muted-foreground">
                  학부모 명의 계좌
                </span>
              )}
            </p>
            <CashAccountLine item={item} />
            <div className="flex gap-2">
              <Input
                placeholder="송금증 번호 또는 송금 내역 입력"
                value={proofs[cashRowKey(item)] ?? ""}
                onChange={(event) =>
                  setProofs({
                    ...proofs,
                    [cashRowKey(item)]: event.target.value,
                  })
                }
              />
              <Button
                type="button"
                disabled={complete.isPending}
                onClick={() => submit(item)}
              >
                완료 처리
              </Button>
            </div>
            {missing === cashRowKey(item) && (
              <p className="text-sm text-destructive">
                송금증 또는 송금 내역을 입력해주세요.
              </p>
            )}
          </li>
        ))}
      </ul>
      {gate}
    </section>
  );
}

function ApproveForm({
  detail,
  onClose,
  onChanged,
}: {
  detail: RefundDetail;
  onClose: () => void;
  onChanged: () => void;
}) {
  // 학부모 명의 계좌로 받는 신청은 토스가 예금주와 구매자명을 대조해 거절하므로 현금 환급만 있다.
  // 자동 취소 실패 시스템 신청도 같고, 서버는 이 신청에 card_only 를 내리지 않는다(REV-02#1).
  const cashOnly = detail.account_parent_named;
  const [method, setMethod] = useState<RefundMethod | null>(
    cashOnly ? "cash" : "card",
  );
  const [error, setError] = useState<string | null>(null);
  const [closedMessage, setClosedMessage] = useState<string | null>(null);
  // 토스가 거절한 계좌는 다시 보내지 않는다. 결제한 사람에게 직접 받은 계좌를 넣어야 카드 환불을 보낸다.
  const [reentry, setReentry] = useState(EMPTY_ACCOUNT);
  // 현금 환급의 받는 계좌는 결제한 사람이 넣어 둔 계좌를 미리 채운다(REV-01-2#7).
  const [cashAccount, setCashAccount] = useState(
    detail.payer_account ?? EMPTY_ACCOUNT,
  );
  const [adjusting, setAdjusting] = useState(detail.adjusted !== null);
  const fixed = detail.amount_fixed;
  const [typed, setTyped] = useState(
    String(detail.adjusted?.amount ?? detail.amount),
  );
  const [adjustReason, setAdjustReason] = useState(
    detail.adjusted?.reason ?? "",
  );
  // 결제사에 이미 보낸 금액이 있으면 그 금액으로만 다시 보낸다.
  const sent = detail.sent_amount;
  const locked = fixed || sent !== null;
  const limit = refundLimit(detail, method);
  const entered = Math.min(
    adjusting ? Number(typed) : detail.amount,
    limit.amount,
  );
  const amount = sent ?? (fixed ? detail.amount : entered);
  const needsAccount =
    method === "cash" || (detail.account_rejected && method === "card");
  const typedAccount = method === "cash" ? cashAccount : reentry;
  const setTypedAccount = method === "cash" ? setCashAccount : setReentry;
  const changeAccount = (field: keyof RefundAccount) => (value: string) =>
    setTypedAccount((current) => ({ ...current, [field]: value }));
  const queryClient = useQueryClient();
  const approve = useMutation({
    mutationFn: async (chosen: RefundMethod) => {
      const reason = adjustReason.trim();
      const adjustment = {
        amount,
        ...(adjusting && reason && { adjustReason: reason }),
      };
      if (chosen === "card") {
        await completeCardRefund(
          detail.id,
          needsAccount ? reentry : undefined,
          adjustment,
        );
      } else {
        await startCashRefund(detail.id, {
          ...adjustment,
          account: cashAccount,
        });
      }
    },
    onSuccess: (_result, chosen) => {
      toastSuccess(
        chosen === "card"
          ? "토스페이먼츠 API로 환불 요청이 전송되어 처리가 완료되었습니다."
          : "현금 환불 건으로 등록되었습니다. 송금 완료 후 완료 처리 목록에서 마무리해주세요.",
      );
      onChanged();
      onClose();
    },
    onError: (failure) => {
      toastRefundFailure("환불 처리 실패", failure);
      if (failure instanceof ApiError && CLOSING_CODES.has(failure.code)) {
        setClosedMessage(failure.detail);
      }
      if (
        failure instanceof ApiError &&
        failure.code === COMPLETE_REFUND_CODE.REFUND_ACCOUNT_MISMATCH
      ) {
        void queryClient.invalidateQueries({
          queryKey: refundKeys.detail(detail.id),
        });
      }
    },
  });

  function submit() {
    // 상한까지 줄인 값은 조정이 아니다. 그보다 다르게 넣으면 사유를 꼭 받는다(서버도 WC165 로 본다).
    const reasonMissing =
      !locked &&
      amount !== Math.min(detail.amount, limit.amount) &&
      !adjustReason.trim();
    // 0원은 결제사에 보낼 수 없는 금액이다.
    const invalid =
      validateRefundSubmit({
        method,
        amount: amount > 0 ? amount : Number.NaN,
      }) ??
      (reasonMissing
        ? "기준 환불액과 다르게 조정하는 경우 조정 사유를 입력해주세요."
        : null) ??
      (needsAccount &&
      !(typedAccount.bank && typedAccount.account && typedAccount.holder.trim())
        ? "환불 계좌 정보를 모두 입력해주세요."
        : null);
    setError(invalid);
    if (invalid || !method || approve.isPending) return;
    approve.mutate(method);
  }

  return (
    <>
      <RefundInfo
        base={detail.amount}
        limit={limit.amount}
        notice={locked ? null : refundLimitNotice(detail, limit)}
        adjusting={adjusting}
        entered={
          adjusting && typed === "" ? "" : amount.toLocaleString("ko-KR")
        }
        onAdjustingChange={setAdjusting}
        onEnteredChange={setTyped}
        reason={adjustReason}
        onReasonChange={setAdjustReason}
        locked={locked}
      />
      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">환불 방법</h3>
        <div role="radiogroup" aria-label="환불 방법" className="grid gap-1.5">
          {(Object.keys(METHOD_LABEL) as RefundMethod[])
            .filter(
              (value) =>
                !(cashOnly && value === "card") &&
                !(detail.card_only && value === "cash"),
            )
            .map((value) => (
              <label
                key={value}
                className="flex min-h-6 items-center gap-2 py-1 text-sm"
              >
                <input
                  type="radio"
                  className="size-4"
                  name="refund-method"
                  value={value}
                  checked={method === value}
                  onChange={() => setMethod(value)}
                />
                {METHOD_LABEL[value]}
              </label>
            ))}
        </div>
        {detail.account_rejected && (
          <p className="text-sm text-muted-foreground">
            토스에서 환불 계좌를 거절했습니다. 결제한 사람에게 다시 받은 계좌를
            넣거나 현금 환급으로 처리해 주세요.
          </p>
        )}
        {needsAccount && (
          <RefundAccountInputs
            bank={typedAccount.bank}
            account={typedAccount.account}
            holder={typedAccount.holder}
            onBankChange={changeAccount("bank")}
            onAccountChange={changeAccount("account")}
            onHolderChange={changeAccount("holder")}
          />
        )}
        {cashOnly && (
          <p className="text-sm text-muted-foreground">
            학부모 명의 계좌로 받는 환불이라 토스 자동 환불이 되지 않습니다.{" "}
            {callConfirmNotice(detail.payer_phone)}
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {closedMessage && (
          <p role="alert" className="text-sm text-destructive">
            {closedMessage}
          </p>
        )}
      </section>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          뒤로가기
        </Button>
        <Button
          type="button"
          className="bg-foreground text-background hover:bg-foreground/80"
          disabled={closedMessage !== null || approve.isPending}
          onClick={submit}
        >
          {approveButtonLabel(amount)}
        </Button>
      </DialogFooter>
    </>
  );
}

export default function RefundAmountDialog({
  refundRequestId,
  source = "request",
  onClose,
  onChanged,
}: RefundAmountDialogProps) {
  const { data: detail } = useQuery({
    ...refundDetailQuery(refundRequestId),
    enabled: source === "request",
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="max-h-[90vh] overflow-y-auto sm:max-w-[32rem]">
        <DialogHeader>
          <DialogTitle>환불 금액 계산</DialogTitle>
          <DialogDescription className="sr-only">
            취소 상품과 결제 금액을 확인하고 환불 방법을 골라 처리합니다.
          </DialogDescription>
        </DialogHeader>
        {source === "manual" && (
          <CashPendingList
            onChanged={() => {
              onChanged();
              onClose();
            }}
          />
        )}
        {detail && (
          <div className="grid gap-5">
            <CancelledProduct detail={detail} />
            <PaymentInfo detail={detail} />
            {detail.status === "cash_pending" ? (
              <CashPendingList
                onChanged={() => {
                  onChanged();
                  onClose();
                }}
              />
            ) : (
              <ApproveForm
                detail={detail}
                onClose={onClose}
                onChanged={onChanged}
              />
            )}
          </div>
        )}
      </DialogContentBox>
    </Dialog>
  );
}
