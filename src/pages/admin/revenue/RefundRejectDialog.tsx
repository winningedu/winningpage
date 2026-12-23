// 환불 신청 반려(REV-02#6). 반려 사유를 묻고 기본 글은 "환불 규정에 부합하지 않음"이고, 계좌 확인 통화가 안 된 학부모 명의 신청은 연락이나 재신청을 청한다(REV-02#1). 비우면 서버가 "사유 미입력"으로 저장한다.

import { REJECT_REASON_MAX } from "@winning/shared/refund/contract.js";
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

interface RefundRejectDialogProps {
  pending: boolean;
  /** 학부모 명의 계좌의 확인 통화를 앞둔 승인 신청이다. */
  accountCall: boolean;
  onSubmit: (reason: string) => void;
  onClose: () => void;
}

export default function RefundRejectDialog({
  pending,
  accountCall,
  onSubmit,
  onClose,
}: RefundRejectDialogProps) {
  const [reason, setReason] = useState(
    accountCall
      ? "계좌 확인이 안 되었어요. 연락을 받으시거나 다시 신청해 주세요."
      : "환불 규정에 부합하지 않음",
  );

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
