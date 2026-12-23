// 환불 신청 상세의 지연배상금 칸(REV-02#1.17, REV-02#1.18). 환불 금액과 따로 보인다.
// 카드와 간편결제 건은 대금 낸 날을 넣고, 환급을 마친 건은 회사 계좌에서 보낸 기록을 한 번 남긴다.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import type { RefundLateCompensation } from "@winning/shared/refund/contract.js";
import { type ComponentProps, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  refundKeys,
  saveCardPaidOn,
  sendLateCompensation,
} from "@/pages/admin/revenue/refundApi";
import { toastRefundFailure } from "@/pages/admin/revenue/refundFailure";
import { formatWon } from "@/pages/admin/revenue/refundStatus";
import { toastSuccess } from "@/pages/admin/shared/adminToast";

interface LateCompensationSectionProps {
  refundRequestId: number;
  late: RefundLateCompensation;
  /** 환급을 마친 신청이다. 송금 기록은 이때부터 남긴다. */
  completed: boolean;
  canEdit: boolean;
}

function Field({
  label,
  className,
  ...input
}: { label: string } & ComponentProps<typeof Input>) {
  const id = useId();
  return (
    <div className={cn("grid gap-1", className)}>
      <label htmlFor={id} className="text-sm text-muted-foreground">
        {label}
      </label>
      <Input id={id} {...input} />
    </div>
  );
}

export default function LateCompensationSection({
  refundRequestId,
  late,
  completed,
  canEdit,
}: LateCompensationSectionProps) {
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: refundKeys.detail(refundRequestId),
    });
  const [cardPaidOn, setCardPaidOn] = useState(late.card_paid_on ?? "");
  const [bank, setBank] = useState("");
  const [account, setAccount] = useState("");
  const [holder, setHolder] = useState("");
  const saveDate = useMutation({
    mutationFn: () => saveCardPaidOn(refundRequestId, cardPaidOn),
    onSuccess: () => {
      toastSuccess("카드 대금 낸 날을 저장했습니다.");
      refresh();
    },
    onError: (error) => toastRefundFailure("카드 대금 낸 날 저장 실패", error),
  });
  const send = useMutation({
    mutationFn: () =>
      sendLateCompensation(refundRequestId, { bank, account, holder }),
    onSuccess: () => {
      toastSuccess("지연배상금 송금 기록을 남겼습니다.");
      refresh();
    },
    onError: (error) => toastRefundFailure("지연배상금 송금 기록 실패", error),
  });

  const rows: [string, string][] = [
    ["환급 기한", late.due_date],
    ...(late.route === "card"
      ? ([["카드 대금 낸 날", late.card_paid_on ?? "입력 전"]] as [
          string,
          string,
        ][])
      : []),
    ["지연 일수", `${late.late_days}일`],
    ["지연배상금", formatWon(late.amount)],
    ["일수를 센 날", late.counted_through],
    ...(late.sent
      ? ([
          ["송금일", formatDateTimeDotted(late.sent.sent_at)],
          ["송금 금액", formatWon(late.sent.amount)],
          ["받은 계좌", `${late.sent.bank} ${late.sent.account_masked}`],
          ["예금주", late.sent.holder],
          ["처리자", late.sent.by_name ?? ""],
        ] as [string, string][])
      : []),
  ];
  const editable = canEdit && !late.sent;

  return (
    <section aria-label="지연배상금" className="grid gap-2">
      <dl className="grid gap-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 text-sm">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {editable && late.route === "card" && (
        <div className="flex items-end gap-2">
          <Field
            label="카드 대금 낸 날"
            className="flex-1"
            type="date"
            value={cardPaidOn}
            onChange={(event) => setCardPaidOn(event.target.value)}
          />
          <Button
            type="button"
            disabled={cardPaidOn === "" || saveDate.isPending}
            onClick={() => saveDate.mutate()}
          >
            대금 낸 날 저장
          </Button>
        </div>
      )}
      {editable && completed && late.late_days > 0 && (
        <div className="grid gap-2">
          <Field
            label="은행"
            value={bank}
            onChange={(e) => setBank(e.target.value)}
          />
          <Field
            label="계좌번호"
            inputMode="numeric"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
          />
          <Field
            label="예금주"
            value={holder}
            onChange={(e) => setHolder(e.target.value)}
          />
          <Button
            type="button"
            className="justify-self-end"
            disabled={
              bank.trim() === "" ||
              account.trim() === "" ||
              holder.trim() === "" ||
              send.isPending
            }
            onClick={() => send.mutate()}
          >
            지연배상금 송금 기록
          </Button>
        </div>
      )}
    </section>
  );
}
