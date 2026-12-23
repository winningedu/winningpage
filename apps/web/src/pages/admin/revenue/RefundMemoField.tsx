// 환불 신청 상세의 관리자 메모(REV-02-1#2). 환불 신청 메뉴의 수정 권한이 있고 닫히지 않은 신청만 저장한다.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { REFUND_MEMO_MAX } from "@winning/shared/refund/contract.js";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { refundKeys, saveRefundMemo } from "@/pages/admin/revenue/refundApi";
import { toastRefundFailure } from "@/pages/admin/revenue/refundFailure";
import { toastSuccess } from "@/pages/admin/shared/adminToast";

interface RefundMemoFieldProps {
  refundRequestId: number;
  savedMemo: string | null;
  editable: boolean;
}

export default function RefundMemoField({
  refundRequestId,
  savedMemo,
  editable,
}: RefundMemoFieldProps) {
  const fieldId = useId();
  const queryClient = useQueryClient();
  const [memo, setMemo] = useState(savedMemo ?? "");
  const save = useMutation({
    mutationFn: () => saveRefundMemo(refundRequestId, memo),
    onSuccess: () => {
      toastSuccess("관리자 메모를 저장했습니다.");
      queryClient.invalidateQueries({
        queryKey: refundKeys.detail(refundRequestId),
      });
    },
    onError: (error) => toastRefundFailure("관리자 메모 저장 실패", error),
  });

  return (
    <div className="grid gap-2">
      <label htmlFor={fieldId} className="text-sm text-muted-foreground">
        관리자 메모
      </label>
      <Textarea
        id={fieldId}
        value={memo}
        maxLength={REFUND_MEMO_MAX}
        readOnly={!editable}
        onChange={(event) => setMemo(event.target.value)}
      />
      {editable && (
        <Button
          type="button"
          className="justify-self-end"
          disabled={save.isPending}
          onClick={() => save.mutate()}
        >
          저장
        </Button>
      )}
    </div>
  );
}
