// 환불 신청 반려(REV-02#6). 반려 사유를 묻고 기본 글은 "환불 규정에 부합하지 않음"이다. 비우면 서버가 "사유 미입력"으로 저장한다.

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
import { Textarea } from "@/components/ui/textarea";
import { REJECT_REASON_MAX } from "../../../../shared/refund/contract.js";

interface RefundRejectDialogProps {
  pending: boolean;
  onSubmit: (reason: string) => void;
  onClose: () => void;
}

export default function RefundRejectDialog({
  pending,
  onSubmit,
  onClose,
}: RefundRejectDialogProps) {
  const [reason, setReason] = useState("환불 규정에 부합하지 않음");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="sm:max-w-[28rem]">
        <DialogHeader>
          <DialogTitle>환불 신청 반려</DialogTitle>
          <DialogDescription>반려 사유를 적어 주세요.</DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label="반려 사유"
          maxLength={REJECT_REASON_MAX}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={() => onSubmit(reason)}
          >
            반려하기
          </Button>
        </DialogFooter>
      </DialogContentBox>
    </Dialog>
  );
}
