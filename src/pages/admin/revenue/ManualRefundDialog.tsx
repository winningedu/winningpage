// 수동처리 환불 창(REV-01-2 수동 모드). 매출/환불 관리 줄의 "수동처리"가 연다(REV-01#17).
// 위에서부터 취소 상품(항목마다 체크), 결제 정보, 환불 정보, 환불 방법, 요청일, 버튼이다.
// 창 하나는 창 키 하나다. 창을 열 때 만든 uuid 를 재시도에도 그대로 보내고, 결제사 결과를 알 수 없을 때만 같은 내용으로 다시 누를 수 있다.

import { useMutation, useQuery } from "@tanstack/react-query";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import {
  MANUAL_CASH_REGISTERED_MESSAGE,
  MANUAL_REFUND_CODE,
  MANUAL_REFUND_KINDS,
  MANUAL_REFUND_METHODS,
  MANUAL_REFUND_REASON_MAX,
  type ManualRefundContext,
} from "@winning/shared/refund/manual.js";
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
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/http/client";
import { callConfirmNotice } from "@/pages/admin/revenue/cashRefundNotice";
import {
  createManualRefund,
  manualRefundContextQuery,
  manualRefundQuoteQuery,
} from "@/pages/admin/revenue/manualRefundApi";
import { usedText, validityText } from "@/pages/admin/revenue/passUsageText";
import RefundAccountInputs from "@/pages/admin/revenue/RefundAccountInputs";
import RefundComponentPicker from "@/pages/admin/revenue/RefundComponentPicker";
import { toastRefundFailure } from "@/pages/admin/revenue/refundFailure";
import { formatWon, METHOD_LABEL } from "@/pages/admin/revenue/refundStatus";
import { toastSuccess } from "@/pages/admin/shared/adminToast";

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
  struck?: boolean;
}

export const KIND_LABEL: Record<(typeof MANUAL_REFUND_KINDS)[number], string> =
  {
    general: "일반",
    legal_guardian_cancel: "법정대리인 취소",
  };

const NO_LIVE_PASS_LEGAL_LABEL = "법정대리인 취소 (이용권 없음)";

const won = (amount: number | null) =>
  amount === null ? "" : formatWon(amount);

function InfoRow({ label, value, struck = false }: InfoRowProps) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <dt className={`text-muted-foreground ${struck ? "line-through" : ""}`}>
        {label}
      </dt>
      <dd className={`text-right font-medium ${struck ? "line-through" : ""}`}>
        {value}
      </dd>
    </div>
  );
}

const TIME_ZONE_MISSING_MESSAGE =
  "결제한 회원의 시간대가 없어 수동처리할 수 없습니다.";

// 결과를 알 수 없거나(응답 없음, 결제사 결과 불명) 입력이 틀린 실패는 같은 창에서 다시 누를 수 있다. 그 밖의 응답은 확정된 거절이라 창을 다시 쓰지 않는다.
function isReusableFailure(failure: unknown): boolean {
  if (!(failure instanceof ApiError)) return true;
  return (
    failure.status === null ||
    failure.status === 400 ||
    failure.status === 422 ||
    failure.code === MANUAL_REFUND_CODE.TOSS_OUTCOME_UNKNOWN
  );
}

function ManualRefundForm({ context, orderId, onClose, onChanged }: FormProps) {
  const [windowKey] = useState(() => crypto.randomUUID());
  const [chosen, setChosen] = useState<number[]>([]);
  const [reason, setReason] = useState("");
  const [kind, setKind] =
    useState<(typeof MANUAL_REFUND_KINDS)[number]>("general");
  // 학생이 결제한 주문의 환불 계좌를 학부모 명의로 받았으면 토스가 예금주를 대조해 거절하므로 현금 환급만 있다.
  const cashOnly =
    context.student_paid && context.refund_account_hint?.parent_named === true;
  const [method, setMethod] = useState<(typeof MANUAL_REFUND_METHODS)[number]>(
    cashOnly ? "cash" : "card",
  );
  const hint = context.refund_account_hint;
  const [bank, setBank] = useState(hint?.bank ?? "");
  const [accountNumber, setAccountNumber] = useState(hint?.account ?? "");
  const [holder, setHolder] = useState(hint?.holder ?? "");
  // 현금 환급은 송금할 계좌를 꼭 받고(REV-01-2#7), 카드 환불은 가상계좌 결제에서만 받는다.
  const needsAccount = method === "cash" || context.is_virtual_account;
  const [adjusted, setAdjusted] = useState(false);
  const [finalText, setFinalText] = useState("");
  const [requestDate, setRequestDate] = useState(
    context.today_in_payer_zone ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [closedMessage, setClosedMessage] = useState<string | null>(null);
  const noZone = context.time_zone_missing;

  const legal = kind === "legal_guardian_cancel";
  // 법정대리인 취소는 항목을 통째로 거두므로 구성을 고르지 않는다.
  const [excluded, setExcluded] = useState<string[]>([]);
  const dropped = legal ? [] : excluded;
  const chosenItems = context.items.filter((item) =>
    chosen.includes(item.order_item_id),
  );
  const chosenGrants = chosenItems.flatMap((item) =>
    item.components.map((component) => component.grant_id),
  );
  // 뺀 구성이 없으면 보내지 않는다. 서버는 항목의 모든 구성으로 본다.
  const grantIds = chosenGrants.some((id) => dropped.includes(id))
    ? chosenGrants.filter((id) => !dropped.includes(id))
    : undefined;
  const emptied = chosenItems.some(
    (item) =>
      item.components.length > 0 &&
      item.components.every((component) =>
        dropped.includes(component.grant_id),
      ),
  );
  const needsItem = context.has_live_pass;
  const itemsReady = (!needsItem || chosen.length > 0) && !emptied;
  const { data: quote } = useQuery({
    ...manualRefundQuoteQuery({
      orderId,
      orderItemIds: chosen,
      grantIds,
      requestDate,
    }),
    enabled: itemsReady && requestDate !== "" && !noZone,
  });
  const amount = adjusted
    ? Number(finalText || 0)
    : legal
      ? context.max_refund
      : (quote?.final ?? 0);
  const differsFromQuote = amount !== quote?.final;

  const approve = useMutation({
    mutationFn: () =>
      createManualRefund({
        windowKey,
        orderId,
        orderItemIds: chosen,
        ...(grantIds && { grantIds }),
        kind,
        method,
        amount,
        adjusted: adjusted || (legal && differsFromQuote),
        reason: reason.trim(),
        requestDate,
        ...(needsAccount && { refundAccount: { bank, accountNumber, holder } }),
      }),
    onSuccess: () => {
      toastSuccess(
        method === "card"
          ? "토스페이먼츠 API로 환불 요청이 전송되어 처리가 완료되었습니다."
          : MANUAL_CASH_REGISTERED_MESSAGE,
      );
      onChanged();
      onClose();
    },
    onError: (failure) => {
      toastRefundFailure("수동처리 실패", failure);
      if (!isReusableFailure(failure) && failure instanceof ApiError) {
        setClosedMessage(failure.detail);
      }
    },
  });

  function toggle(id: number) {
    setChosen((now) =>
      now.includes(id) ? now.filter((value) => value !== id) : [...now, id],
    );
  }

  function toggleComponent(grantId: string) {
    setExcluded((now) =>
      now.includes(grantId)
        ? now.filter((value) => value !== grantId)
        : [...now, grantId],
    );
  }

  function changeKind(next: (typeof MANUAL_REFUND_KINDS)[number]) {
    setKind(next);
    if (next === "legal_guardian_cancel") {
      setChosen(
        context.items
          .filter((item) => item.live)
          .map((item) => item.order_item_id),
      );
    }
  }

  function changeAdjusted(next: boolean) {
    setAdjusted(next);
    if (next) setFinalText(String(quote?.final ?? 0));
  }

  function changeFinal(text: string) {
    const digits = text.replace(/\D/g, "");
    setFinalText(
      digits === "" ? "" : String(Math.min(Number(digits), context.max_refund)),
    );
  }

  function submit() {
    if (!reason.trim()) {
      setError(
        adjusted && differsFromQuote
          ? "기준 환불액과 다르게 조정하는 경우 조정 사유를 입력해주세요."
          : "환불 사유를 입력해주세요.",
      );
      return;
    }
    if (
      requestDate < (context.paid_date_in_payer_zone ?? "") ||
      requestDate > (context.today_in_payer_zone ?? "")
    ) {
      setError("요청일을 확인해주세요.");
      return;
    }
    if (!Number.isInteger(amount) || amount < 1) {
      setError("환불 금액을 확인해주세요.");
      return;
    }
    if (needsAccount && !(bank && accountNumber.trim() && holder.trim())) {
      setError("환불 계좌 정보를 모두 입력해주세요.");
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
        <p className="text-sm text-muted-foreground">상품명</p>
        <ul className="grid gap-1.5">
          {context.items.map((item) => (
            <li key={item.order_item_id}>
              <label className="flex min-h-6 items-center gap-2 py-1 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  aria-label={item.name ?? String(item.order_item_id)}
                  checked={chosen.includes(item.order_item_id)}
                  onChange={() => toggle(item.order_item_id)}
                />
                {item.name}
                {item.revoked && (
                  <span className="text-muted-foreground">(이용권 회수됨)</span>
                )}
              </label>
              {!legal &&
                item.components.length > 1 &&
                chosen.includes(item.order_item_id) && (
                  <RefundComponentPicker
                    components={item.components}
                    excluded={excluded}
                    onToggle={toggleComponent}
                  />
                )}
              <dl className="grid gap-1 pl-6">
                <InfoRow label="사용 횟수" value={usedText(item.pass_usage)} />
                <InfoRow
                  label="유효기간"
                  value={validityText(item.pass_usage)}
                />
              </dl>
            </li>
          ))}
        </ul>
        <dl className="grid gap-1.5">
          <InfoRow label="결제자" value={context.payer_name ?? ""} />
          <InfoRow label="이용 학생" value={context.student_name ?? ""} />
          <InfoRow
            label="결제일시"
            value={context.paid_at ? formatDateTimeDotted(context.paid_at) : ""}
          />
        </dl>
        <label className="grid gap-1 text-sm" htmlFor="manual-refund-kind">
          <span className="text-muted-foreground">환불 종류</span>
          <NativeSelect
            id="manual-refund-kind"
            value={kind}
            onChange={(event) => changeKind(event.target.value as typeof kind)}
          >
            {MANUAL_REFUND_KINDS.map((value) => (
              <NativeSelectOption
                key={value}
                value={value}
                disabled={value === "legal_guardian_cancel" && !needsItem}
              >
                {value === "legal_guardian_cancel" && !needsItem
                  ? NO_LIVE_PASS_LEGAL_LABEL
                  : KIND_LABEL[value]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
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
          <InfoRow
            label="환불 금액"
            value={won(quote?.calculated ?? null)}
            struck={adjusted}
          />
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
            disabled={!adjusted}
            value={adjusted ? finalText : amount.toLocaleString("ko-KR")}
            onChange={(event) => changeFinal(event.target.value)}
            className="text-right"
          />
          <label className="flex min-h-6 shrink-0 items-center gap-2 py-1 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={adjusted}
              onChange={(event) => changeAdjusted(event.target.checked)}
            />
            환불 금액 조정
          </label>
        </div>
        {adjusted && (
          <p className="text-sm text-muted-foreground">
            최대 환불 금액: {won(context.max_refund)}
          </p>
        )}
        {!adjusted && !legal && quote?.clamped_reason === "max" && (
          <p className="text-sm text-muted-foreground">
            환불 금액이 최대 환불 금액 {won(quote.max_refund)}(낸 금액에서 이미
            환불한 {won(context.amount - quote.max_refund)}을 뺀 값)을 넘어{" "}
            {won(quote.max_refund)}으로 맞췄습니다.
          </p>
        )}
      </section>
      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">환불 방법</h3>
        <div role="radiogroup" aria-label="환불 방법" className="grid gap-1.5">
          {MANUAL_REFUND_METHODS.filter(
            (value) =>
              !(cashOnly && value === "card") &&
              !(value === "cash" && !context.cash_allowed),
          ).map((value) => (
            <label
              key={value}
              className="flex min-h-6 items-center gap-2 py-1 text-sm"
            >
              <input
                type="radio"
                className="size-4"
                name="manual-refund-method"
                value={value}
                checked={method === value}
                onChange={() => setMethod(value)}
              />
              {METHOD_LABEL[value]}
            </label>
          ))}
        </div>
        {cashOnly && (
          <p className="text-sm text-muted-foreground">
            학부모 명의 계좌로 받는 환불이라 토스 자동 환불이 되지 않습니다.{" "}
            {callConfirmNotice(context.payer_phone)}
          </p>
        )}
        {needsAccount && (
          <RefundAccountInputs
            bank={bank}
            account={accountNumber}
            holder={holder}
            onBankChange={setBank}
            onAccountChange={setAccountNumber}
            onHolderChange={setHolder}
          />
        )}
      </section>
      <section className="grid gap-2">
        <label className="grid gap-1 text-sm" htmlFor="manual-refund-date">
          <span className="text-muted-foreground">요청일</span>
          <Input
            id="manual-refund-date"
            type="date"
            min={context.paid_date_in_payer_zone ?? undefined}
            max={context.today_in_payer_zone ?? undefined}
            value={requestDate}
            onChange={(event) => setRequestDate(event.target.value)}
          />
        </label>
        {quote?.refund_due_date && (
          <dl>
            <InfoRow label="환불 기한" value={quote.refund_due_date} />
          </dl>
        )}
        {noZone && (
          <p className="text-sm text-destructive">
            {TIME_ZONE_MISSING_MESSAGE}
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
          disabled={
            !itemsReady || noZone || closedMessage !== null || approve.isPending
          }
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
