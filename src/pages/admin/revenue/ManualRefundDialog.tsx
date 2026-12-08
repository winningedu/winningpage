// 수동처리 환불 창(REV-01-2 수동 모드). 매출/환불 관리 줄의 "수동처리"가 연다(REV-01#17).
// 위에서부터 취소 상품(항목마다 체크), 결제 정보, 환불 정보, 환불 방법, 요청일, 버튼이다.
// 창 하나는 창 키 하나다. 창을 열 때 만든 uuid 를 재시도에도 그대로 보내고, 결제사 결과를 알 수 없을 때만 같은 내용으로 다시 누를 수 있다.

import { useMutation, useQuery } from "@tanstack/react-query";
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
import { Textarea } from "@/components/ui/textarea";
import {
  MANUAL_REFUND_REASON_MAX,
  type ManualRefundContext,
} from "../../../../shared/refund/manual.js";
import { toastSuccess } from "../shared/adminToast";
import {
  createManualRefund,
  manualRefundContextQuery,
  manualRefundQuoteQuery,
} from "./manualRefundApi";
import { toastRefundFailure } from "./refundFailure";
import { formatWon } from "./refundStatus";

interface ManualRefundDialogProps {
  orderId: string;
  onClose: () => void;
  onChanged: () => void;
}

interface FormProps extends ManualRefundDialogProps {
  context: ManualRefundContext;
}

interface InfoRowProps {
  label: string;
  value: string;
}

const won = (amount: number | null) =>
  amount === null ? "" : formatWon(amount);

function InfoRow({ label, value }: InfoRowProps) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}

function ManualRefundForm({ context, orderId, onClose, onChanged }: FormProps) {
  const [windowKey] = useState(() => crypto.randomUUID());
  const [chosen, setChosen] = useState<number[]>([]);
  const [reason, setReason] = useState("");
  const [requestDate, setRequestDate] = useState(
    context.today_in_payer_zone ?? "",
  );
  const [error, setError] = useState<string | null>(null);

  const needsItem = context.has_live_pass;
  const itemsReady = !needsItem || chosen.length > 0;
  const { data: quote } = useQuery({
    ...manualRefundQuoteQuery({
      orderId,
      orderItemIds: chosen,
      requestDate,
    }),
    enabled: itemsReady && requestDate !== "",
  });
  const amount = quote?.final ?? 0;

  const approve = useMutation({
    mutationFn: () =>
      createManualRefund({
        windowKey,
        orderId,
        orderItemIds: chosen,
        kind: "general",
        method: "card",
        amount,
        adjusted: false,
        reason: reason.trim(),
        requestDate,
      }),
    onSuccess: () => {
      toastSuccess(
        "토스페이먼츠 API로 환불 요청이 전송되어 처리가 완료되었습니다.",
      );
      onChanged();
      onClose();
    },
    onError: (failure) => toastRefundFailure("수동처리 실패", failure),
  });

  function toggle(id: number) {
    setChosen((now) =>
      now.includes(id) ? now.filter((value) => value !== id) : [...now, id],
    );
  }

  function submit() {
    if (!reason.trim()) {
      setError("환불 사유를 입력해주세요.");
      return;
    }
    setError(null);
    if (!approve.isPending) approve.mutate();
  }

  return (
    <div className="grid gap-5">
      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">
          취소 상품 <span className="text-destructive">{chosen.length}</span>
        </h3>
        <ul className="grid gap-1.5">
          {context.items.map((item) => (
            <li key={item.order_item_id}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  aria-label={item.name ?? String(item.order_item_id)}
                  checked={chosen.includes(item.order_item_id)}
                  onChange={() => toggle(item.order_item_id)}
                />
                {item.name}
                {item.revoked && (
                  <span className="text-muted-foreground">(이용권 회수됨)</span>
                )}
              </label>
            </li>
          ))}
        </ul>
        <dl className="grid gap-1.5">
          <InfoRow label="결제자" value={context.payer_name ?? ""} />
          <InfoRow label="이용 학생" value={context.student_name ?? ""} />
        </dl>
        <label className="grid gap-1 text-sm" htmlFor="manual-refund-reason">
          <span className="text-muted-foreground">환불 사유</span>
          <Textarea
            id="manual-refund-reason"
            maxLength={MANUAL_REFUND_REASON_MAX}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      </section>
      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">결제 정보</h3>
        <dl className="grid gap-1.5">
          <InfoRow label="정상가" value={won(context.list_amount)} />
          <InfoRow label="할인가" value={won(context.discount_amount)} />
          <Separator />
          <InfoRow label="판매가" value={won(context.amount)} />
        </dl>
      </section>
      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">환불 정보</h3>
        <dl className="grid gap-1.5">
          <InfoRow label="환불 금액" value={won(quote?.calculated ?? null)} />
        </dl>
        <div className="flex items-center gap-3">
          <label
            htmlFor="manual-refund-final-amount"
            className="shrink-0 text-sm text-muted-foreground"
          >
            최종 환불 금액
          </label>
          <Input
            id="manual-refund-final-amount"
            disabled
            value={amount.toLocaleString("ko-KR")}
            className="text-right"
          />
        </div>
      </section>
      <section className="grid gap-2">
        <label className="grid gap-1 text-sm" htmlFor="manual-refund-date">
          <span className="text-muted-foreground">요청일</span>
          <Input
            id="manual-refund-date"
            type="date"
            value={requestDate}
            onChange={(event) => setRequestDate(event.target.value)}
          />
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </section>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          뒤로가기
        </Button>
        <Button
          type="button"
          disabled={!itemsReady || approve.isPending}
          onClick={submit}
        >
          {formatWon(amount)} 환불 수동처리
        </Button>
      </DialogFooter>
    </div>
  );
}

export default function ManualRefundDialog(props: ManualRefundDialogProps) {
  const { data: context } = useQuery(manualRefundContextQuery(props.orderId));

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContentBox className="max-h-[90vh] overflow-y-auto sm:max-w-[32rem]">
        <DialogHeader>
          <DialogTitle>환불 금액 계산</DialogTitle>
          <DialogDescription className="sr-only">
            결제가 끝난 주문을 관리자가 직접 환불합니다.
          </DialogDescription>
        </DialogHeader>
        {context && <ManualRefundForm {...props} context={context} />}
      </DialogContentBox>
    </Dialog>
  );
}
