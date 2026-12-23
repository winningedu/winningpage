// 매출취소 입력(REV-05#5). 주문 전체를 취소한다. 결제사에는 취소를 보내지 않는다.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  SALE_ADJUST_TYPES,
  type SaleTarget,
  saleCancellationBody,
} from "@winning/shared/sales-adjustment/contract.js";
import { type FormEvent, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/http/client";
import { formatMoney } from "@/pages/admin/revenue/format";
import SaleTargetInfo from "@/pages/admin/revenue/SaleTargetInfo";
import {
  createSaleCancellation,
  refreshSales,
} from "@/pages/admin/revenue/salesAdjustApi";
import { toastSuccess } from "@/pages/admin/shared/adminToast";
import { ActionButton, Field, Select } from "@/pages/admin/shared/formFields";
import {
  useCanEditMenu,
  useCanEditSection,
} from "@/pages/admin/shared/sectionEditAccess";

interface SaleCancelFormProps {
  target: SaleTarget;
  /** 같은 주문의 매출 줄 전부. */
  lines: SaleTarget[];
  onClose: () => void;
  /** 환불이 필요한 취소가 만든 환불 신청(REV-05#6.2). */
  onRefund: (refundRequestId: number) => void;
}

export default function SaleCancelForm({
  target,
  lines,
  onClose,
  onRefund,
}: SaleCancelFormProps) {
  const queryClient = useQueryClient();
  const canEdit = useCanEditSection();
  // 환불 금액 계산 창은 환불 신청 내역의 수정 권한으로만 처리할 수 있다.
  const canProcessRefund = useCanEditMenu("refundRequests");
  const [type, setType] = useState("특수사항");
  const [processor, setProcessor] = useState("");
  const [detail, setDetail] = useState("");
  const [refundNeeded, setRefundNeeded] = useState(false);
  const refundHelpId = useId();
  const amount = lines.reduce((sum, line) => sum + line.paid_amount, 0);
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: createSaleCancellation,
    onSuccess: async ({ refund_request_id }) => {
      if (refund_request_id === null) {
        toastSuccess(
          "매출 취소가 등록되어 매출 내역과 매출 취소 명단에 반영되었습니다.",
          '결제사에는 취소를 보내지 않습니다. 고객에게 돈을 돌려주려면 매출 상세의 "수동처리"로 진행해 주세요.',
        );
      } else if (canProcessRefund) {
        toastSuccess(
          "매출 취소가 등록되었습니다. 고객 환불이 필요해 환불처리 화면으로 이동합니다.",
        );
        onRefund(refund_request_id);
      } else {
        // 환불 신청은 승인 상태로 환불 신청 내역에 남아 권한이 있는 관리자가 처리한다.
        toastSuccess(
          "매출 취소가 등록되었습니다. 고객 환불이 필요해 환불 신청이 만들어졌습니다. 환불 신청 수정 권한이 있는 관리자가 환불 신청 내역에서 처리합니다.",
        );
      }
      onClose();
      await refreshSales(queryClient);
    },
    onError: (cause) =>
      setError(
        cause instanceof ApiError
          ? cause.detail
          : "매출 취소를 처리하지 못했어요.",
      ),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const body = saleCancellationBody.safeParse({
      orderId: target.order_id,
      type,
      detail,
      processorName: processor,
      refundNeeded,
    });
    setError(body.success ? "" : (body.error.issues[0]?.message ?? ""));
    if (body.success) mutation.mutate(body.data);
  }

  return (
    <form onSubmit={submit} noValidate>
      <SaleTargetInfo
        orderId={target.order_id}
        approveNo={target.approve_no}
        studentName={target.student_name}
        program={lines.map((line) => line.item_name).join(", ")}
        paidAt={target.paid_at}
        amount={amount}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="취소 금액">
          <Input value={formatMoney(amount)} readOnly />
        </Field>
        <Field label="취소 유형">
          <Select value={type} onChange={setType} aria-label="취소 유형">
            {SALE_ADJUST_TYPES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="처리자">
          <Input
            value={processor}
            onChange={(event) => setProcessor(event.target.value)}
          />
        </Field>
      </div>
      <Field label="세부 내용">
        <Textarea
          rows={3}
          value={detail}
          onChange={(event) => setDetail(event.target.value)}
        />
      </Field>
      <label className="mt-4 flex min-h-6 items-center gap-2 py-1 text-sm font-medium">
        <input
          type="checkbox"
          checked={refundNeeded}
          onChange={(event) => setRefundNeeded(event.target.checked)}
          aria-describedby={refundHelpId}
          className="size-4 accent-primary"
        />
        고객에게 환불이 필요한가요?
      </label>
      <p id={refundHelpId} className="mt-1 text-xs text-muted-foreground">
        체크하면 완료 후 자동으로 환불처리 화면으로 이동해 이어서 처리할 수
        있습니다.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <ActionButton variant="light" onClick={onClose}>
          취소
        </ActionButton>
        <ActionButton type="submit" disabled={!canEdit || mutation.isPending}>
          완료
        </ActionButton>
      </div>
    </form>
  );
}
