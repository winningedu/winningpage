// 매출조정 입력(REV-05#3). 매출 줄 하나의 실납부금액을 고친다.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  SALE_ADJUST_TYPES,
  type SaleTarget,
  saleAdjustmentBody,
} from "@winning/shared/sales-adjustment/contract.js";
import { type FormEvent, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/http/client";
import { formatMoney } from "@/pages/admin/revenue/format";
import SaleTargetInfo from "@/pages/admin/revenue/SaleTargetInfo";
import {
  createSaleAdjustment,
  refreshSales,
} from "@/pages/admin/revenue/salesAdjustApi";
import { toastSuccess } from "@/pages/admin/shared/adminToast";
import { ActionButton, Field, Select } from "@/pages/admin/shared/formFields";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

interface SaleAdjustFormProps {
  target: SaleTarget;
  onClose: () => void;
}

export default function SaleAdjustForm({
  target,
  onClose,
}: SaleAdjustFormProps) {
  const queryClient = useQueryClient();
  const canEdit = useCanEditSection();
  const [type, setType] = useState("특수사항");
  const [after, setAfter] = useState("");
  const [processor, setProcessor] = useState("");
  const [detail, setDetail] = useState("");
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: createSaleAdjustment,
    onSuccess: async () => {
      toastSuccess(
        "매출 조정이 등록되어 매출 내역과 조정 등록 명단에 반영되었습니다.",
      );
      onClose();
      await refreshSales(queryClient);
    },
    onError: (cause) =>
      setError(
        cause instanceof ApiError
          ? cause.detail
          : "매출 조정을 처리하지 못했어요.",
      ),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const amount = after.trim().replaceAll(",", "");
    const body = saleAdjustmentBody.safeParse({
      orderItemId: target.order_item_id,
      type,
      beforeAmount: target.paid_amount,
      afterAmount: amount === "" ? undefined : Number(amount),
      detail,
      processorName: processor,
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
        program={target.item_name}
        paidAt={target.paid_at}
        amount={target.paid_amount}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Field label="조정 유형">
          <Select value={type} onChange={setType} aria-label="조정 유형">
            {SALE_ADJUST_TYPES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="조정 전 금액">
          <Input value={formatMoney(target.paid_amount)} readOnly />
        </Field>
        <Field label="조정 후 금액">
          <Input
            inputMode="numeric"
            value={after}
            onChange={(event) => setAfter(event.target.value)}
          />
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
          placeholder="환불 사유가 아닌 특수사항 / 기타사항 / 업무실수 등 구체적인 조정 내용을 입력하세요"
          value={detail}
          onChange={(event) => setDetail(event.target.value)}
        />
      </Field>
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
